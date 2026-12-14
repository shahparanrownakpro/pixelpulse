<?php
/**
 * PixelPulse backend core: database, geo lookup, user-agent parsing,
 * traffic-source classification and small helpers.
 * This folder is blocked from public access by app/.htaccess.
 */
declare(strict_types=1);

const PP_ROOT = __DIR__ . '/..';
const PP_DATA = PP_ROOT . '/data';
date_default_timezone_set('Asia/Dhaka'); // dashboard times are shown in this zone
// Set to true only if the site is behind Cloudflare (then its real-visitor-IP headers are trusted)
const TRUST_CLOUDFLARE = false;
function trust_cf(): bool { return TRUST_CLOUDFLARE || getenv('PP_TEST_CF') === '1'; }

function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    if (!is_dir(PP_DATA)) mkdir(PP_DATA, 0750, true);
    $pdo = new PDO('sqlite:' . PP_DATA . '/pixelpulse.sqlite', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON;');
    migrate($pdo);
    return $pdo;
}

function migrate(PDO $pdo): void {
    $v = (int)$pdo->query('PRAGMA user_version')->fetchColumn();
    if ($v === 1) { $pdo->exec("ALTER TABLE leads ADD COLUMN phone TEXT DEFAULT ''; PRAGMA user_version = 2;"); return; }
    if ($v >= 2) return;
    $pdo->exec(<<<SQL
    CREATE TABLE IF NOT EXISTS visitors (
      id TEXT PRIMARY KEY, first_seen INTEGER, last_seen INTEGER, sessions INTEGER DEFAULT 0,
      country TEXT, first_channel TEXT, first_source TEXT, first_landing TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, visitor_id TEXT, started INTEGER, last_seen INTEGER,
      country TEXT, ip_hash TEXT,
      referrer TEXT, ref_domain TEXT, channel TEXT, source TEXT,
      utm_source TEXT, utm_medium TEXT, utm_campaign TEXT, utm_term TEXT, utm_content TEXT,
      landing TEXT, exit_path TEXT, device TEXT, browser TEXT, os TEXT, screen TEXT, lang TEXT, tz TEXT,
      pageviews INTEGER DEFAULT 0, duration INTEGER DEFAULT 0, is_new INTEGER DEFAULT 1, converted INTEGER DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS ix_s_started ON sessions(started);
    CREATE INDEX IF NOT EXISTS ix_s_visitor ON sessions(visitor_id);
    CREATE TABLE IF NOT EXISTS pageviews (
      id TEXT PRIMARY KEY, session_id TEXT, visitor_id TEXT, ts INTEGER, path TEXT, title TEXT,
      duration INTEGER DEFAULT 0, scroll INTEGER DEFAULT 0, seq INTEGER DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS ix_pv_ts ON pageviews(ts);
    CREATE INDEX IF NOT EXISTS ix_pv_session ON pageviews(session_id);
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, visitor_id TEXT, ts INTEGER,
      path TEXT, name TEXT, label TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_ev_ts ON events(ts);
    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, store TEXT, email TEXT, platform TEXT, spend TEXT,
      issue TEXT, setup TEXT, notes TEXT, phone TEXT DEFAULT '', ip TEXT, country TEXT, session_id TEXT, visitor_id TEXT,
      channel TEXT, source TEXT, landing TEXT, form_page TEXT,
      status TEXT DEFAULT 'New', value REAL DEFAULT 0, admin_notes TEXT DEFAULT '', updated INTEGER
    );
    CREATE INDEX IF NOT EXISTS ix_leads_ts ON leads(ts);
    CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS login_attempts (ip_hash TEXT, ts INTEGER);
    PRAGMA user_version = 2;
    SQL);
}

function setting(string $k, ?string $default = null): ?string {
    $st = db()->prepare('SELECT v FROM settings WHERE k=?');
    $st->execute([$k]);
    $v = $st->fetchColumn();
    return $v === false ? $default : $v;
}
function set_setting(string $k, string $v): void {
    db()->prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v')->execute([$k, $v]);
}

/** Secret salt used to hash IPs (raw visitor IPs are never stored in analytics). */
function salt(): string {
    $s = setting('salt');
    if (!$s) { $s = bin2hex(random_bytes(16)); set_setting('salt', $s); }
    return $s;
}

function client_ip(): string {
    // Behind Cloudflare the real visitor IP is in CF-Connecting-IP
    $ip = (trust_cf() ? ($_SERVER['HTTP_CF_CONNECTING_IP'] ?? null) : null) ?? $_SERVER['REMOTE_ADDR'] ?? '';
    return filter_var($ip, FILTER_VALIDATE_IP) ? $ip : '';
}

function ip_hash(string $ip): string {
    return substr(hash('sha256', salt() . '|' . $ip . '|' . date('Y-m-d')), 0, 16);
}

/** Country from IP using the bundled NRO-based database (data/geo4.bin, data/geo6.bin). */
function geo_country(string $ip): string {
    $cf = trust_cf() ? strtoupper($_SERVER['HTTP_CF_IPCOUNTRY'] ?? '') : '';
    if (preg_match('/^[A-Z]{2}$/', $cf) && $cf !== 'XX') return $cf;
    if ($ip === '') return '';
    $bin = @inet_pton($ip);
    if ($bin === false) return '';
    if (strlen($bin) === 4) { $file = PP_DATA . '/geo4.bin'; $w = 4; }
    else { $file = PP_DATA . '/geo6.bin'; $w = 16; }
    if (!is_file($file)) return '';
    $rec = $w + 2;
    $n = intdiv(filesize($file), $rec);
    $fh = fopen($file, 'rb');
    $lo = 0; $hi = $n - 1; $ans = -1;
    while ($lo <= $hi) {
        $mid = ($lo + $hi) >> 1;
        fseek($fh, $mid * $rec);
        $start = fread($fh, $w);
        if (strcmp($start, $bin) <= 0) { $ans = $mid; $lo = $mid + 1; } else { $hi = $mid - 1; }
    }
    $cc = '';
    if ($ans >= 0) { fseek($fh, $ans * $rec + $w); $cc = fread($fh, 2); }
    fclose($fh);
    return ($cc === '--' || !preg_match('/^[A-Z]{2}$/', $cc)) ? '' : $cc;
}

function parse_ua(string $ua): array {
    $device = 'Desktop';
    if (preg_match('/iPad|Tablet|Nexus (7|9|10)|SM-T|Kindle|Silk/i', $ua) || (preg_match('/Android/i', $ua) && !preg_match('/Mobile/i', $ua))) $device = 'Tablet';
    elseif (preg_match('/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i', $ua)) $device = 'Mobile';
    $os = 'Other';
    foreach ([
        'iOS' => '/iPhone|iPad|iPod/i', 'Android' => '/Android/i', 'Windows' => '/Windows NT/i',
        'macOS' => '/Mac OS X|Macintosh/i', 'ChromeOS' => '/CrOS/i', 'Linux' => '/Linux/i',
    ] as $name => $re) { if (preg_match($re, $ua)) { $os = $name; break; } }
    $browser = 'Other';
    foreach ([
        'Edge' => '/Edg\//', 'Opera' => '/OPR\/|Opera/', 'Samsung Internet' => '/SamsungBrowser/',
        'Facebook App' => '/FBAN|FBAV|FB_IAB/', 'Instagram App' => '/Instagram/', 'Firefox' => '/Firefox|FxiOS/',
        'Chrome' => '/Chrome|CriOS/', 'Safari' => '/Safari/',
    ] as $name => $re) { if (preg_match($re, $ua)) { $browser = $name; break; } }
    return [$device, $browser, $os];
}

function is_bot(string $ua): bool {
    return $ua === '' || (bool)preg_match('/bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|curl|wget|python|httpclient|monitor|scan/i', $ua);
}

/** Classify where a visit came from: AI assistant, search, social, email, paid, referral or direct. */
function classify_source(string $refDomain, array $utm): array {
    $src = strtolower($utm['utm_source'] ?? '');
    $med = strtolower($utm['utm_medium'] ?? '');
    $d = strtolower(preg_replace('/^www\./', '', $refDomain));
    $ai = ['chatgpt.com' => 'ChatGPT', 'chat.openai.com' => 'ChatGPT', 'perplexity.ai' => 'Perplexity', 'claude.ai' => 'Claude',
           'gemini.google.com' => 'Gemini', 'copilot.microsoft.com' => 'Copilot', 'bing.com/chat' => 'Copilot',
           'you.com' => 'You.com', 'phind.com' => 'Phind', 'meta.ai' => 'Meta AI', 'grok.com' => 'Grok', 'deepseek.com' => 'DeepSeek', 'chat.deepseek.com' => 'DeepSeek'];
    $search = ['google.' => 'Google', 'bing.com' => 'Bing', 'duckduckgo.com' => 'DuckDuckGo', 'yahoo.' => 'Yahoo', 'yandex.' => 'Yandex', 'baidu.com' => 'Baidu', 'ecosia.org' => 'Ecosia', 'brave.com' => 'Brave Search'];
    $social = ['facebook.com' => 'Facebook', 'fb.com' => 'Facebook', 'm.facebook.com' => 'Facebook', 'l.facebook.com' => 'Facebook', 'lm.facebook.com' => 'Facebook',
               'instagram.com' => 'Instagram', 'l.instagram.com' => 'Instagram', 'linkedin.com' => 'LinkedIn', 'lnkd.in' => 'LinkedIn',
               't.co' => 'X / Twitter', 'x.com' => 'X / Twitter', 'twitter.com' => 'X / Twitter', 'youtube.com' => 'YouTube',
               'reddit.com' => 'Reddit', 'tiktok.com' => 'TikTok', 'pinterest.com' => 'Pinterest', 'quora.com' => 'Quora', 'threads.net' => 'Threads'];

    // AI assistants (by referrer, or by utm_source such as utm_source=chatgpt.com)
    foreach ($ai as $k => $name) {
        $root = explode('.', $k)[0];
        if ($d === $k || str_ends_with($d, '.' . $k) || ($src !== '' && ($src === $k || str_contains($src, $root)))) return ['AI assistant', $name];
    }
    // Tagged links (UTM) win over the referrer
    if ($src !== '' || $med !== '') {
        if (in_array($med, ['cpc', 'ppc', 'paid', 'paidsocial', 'paid_social', 'display', 'cpm', 'ads'])) return ['Paid', $src ?: 'Paid'];
        if ($med === 'email' || $src === 'newsletter') return ['Email', $src ?: 'Email'];
        foreach ($social as $k => $name) if ($src === $k || $src === explode('.', $k)[0]) return ['Social', $name];
        if (in_array($src, ['x', 'twitter', 'fb', 'ig'])) return ['Social', ['x' => 'X / Twitter', 'twitter' => 'X / Twitter', 'fb' => 'Facebook', 'ig' => 'Instagram'][$src]];
        if ($med === 'social') return ['Social', ucfirst($src)];
        foreach ($search as $k => $name) if (str_contains($src, rtrim($k, '.'))) return ['Organic search', $name];
        return ['Campaign', $src ?: $med];
    }
    if (str_contains($d, 'mail.')) return ['Email', $d];
    foreach ($search as $k => $name) if (str_contains($d, $k)) return ['Organic search', $name];
    foreach ($social as $k => $name) if ($d === $k || str_ends_with($d, '.' . $k)) return ['Social', $name];
    if ($d !== '') return ['Referral', $d];
    return ['Direct', 'Direct'];
}

function json_out($data, int $code = 200): void {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function clip($v, int $max = 300): string {
    $v = trim((string)$v);
    $v = preg_replace('/[\x00-\x1F\x7F]/u', ' ', $v) ?? '';
    return mb_substr($v, 0, $max);
}

function valid_id($v): bool { return is_string($v) && preg_match('/^[A-Za-z0-9_-]{8,40}$/', $v) === 1; }

/** Delete analytics older than the retention setting (leads are never auto-deleted). */
function apply_retention(): void {
    $days = (int)setting('retention_days', '365');
    if ($days < 30) return;
    $last = (int)setting('retention_run', '0');
    if (time() - $last < 86400) return;
    $cut = time() - $days * 86400;
    $pdo = db();
    $pdo->prepare('DELETE FROM pageviews WHERE ts < ?')->execute([$cut]);
    $pdo->prepare('DELETE FROM events WHERE ts < ?')->execute([$cut]);
    $pdo->prepare('DELETE FROM sessions WHERE started < ?')->execute([$cut]);
    set_setting('retention_run', (string)time());
}
