<?php
/** PixelPulse admin JSON API. Every call needs a logged-in admin session. */
declare(strict_types=1);
require __DIR__ . '/auth.php';

if (!is_logged_in()) json_out(['error' => 'auth'], 401);
if ($_SERVER['REQUEST_METHOD'] === 'POST' && !hash_equals(csrf_token(), $_SERVER['HTTP_X_CSRF'] ?? '')) json_out(['error' => 'csrf'], 403);

$pdo = db();
apply_retention();
$a = $_GET['a'] ?? 'overview';

// ---------- date range (dates are in Asia/Dhaka) ----------
function range_ts(): array {
    $tz = new DateTimeZone('Asia/Dhaka');
    $to = DateTime::createFromFormat('Y-m-d', $_GET['to'] ?? '', $tz) ?: new DateTime('now', $tz);
    $from = DateTime::createFromFormat('Y-m-d', $_GET['from'] ?? '', $tz) ?: (clone $to)->modify('-6 days');
    $from->setTime(0, 0); $to->setTime(23, 59, 59);
    if ($from > $to) [$from, $to] = [$to, $from];
    return [$from->getTimestamp(), $to->getTimestamp()];
}
[$F, $T] = range_ts();
$days = max(1, (int)round(($T - $F + 1) / 86400));

function q(string $sql, array $p = []): array { $st = db()->prepare($sql); $st->execute($p); return $st->fetchAll(); }
function q1(string $sql, array $p = []) { $st = db()->prepare($sql); $st->execute($p); return $st->fetchColumn(); }

/** Optional filters on the sessions table (from the dashboard filter bar). */
function sfilter(string $alias = 's'): array {
    $w = []; $p = [];
    foreach (['country', 'channel', 'device', 'source'] as $k) {
        if (!empty($_GET[$k])) { $w[] = "$alias.$k = ?"; $p[] = (string)$_GET[$k]; }
    }
    return [$w ? ' AND ' . implode(' AND ', $w) : '', $p];
}

function kpis(int $F, int $T): array {
    [$fw, $fp] = sfilter();
    $r = q("SELECT COUNT(*) sessions, COUNT(DISTINCT visitor_id) visitors, COALESCE(SUM(pageviews),0) pageviews,
                   COALESCE(AVG(duration),0) avg_duration, COALESCE(AVG(pageviews),0) pps,
                   COALESCE(AVG(CASE WHEN pageviews<=1 THEN 1.0 ELSE 0 END),0) bounce,
                   COALESCE(SUM(is_new),0) new_visitors, COALESCE(SUM(converted),0) conversions
            FROM sessions s WHERE started BETWEEN ? AND ? $fw", array_merge([$F, $T], $fp))[0];
    $r['leads'] = (int)q1('SELECT COUNT(*) FROM leads WHERE ts BETWEEN ? AND ?', [$F, $T]);
    $r['conv_rate'] = $r['sessions'] ? $r['conversions'] / $r['sessions'] : 0;
    return array_map(fn($v) => is_numeric($v) ? $v + 0 : $v, $r);
}

switch ($a) {

case 'overview': {
    $len = $T - $F + 1;
    $cur = kpis($F, $T);
    $prev = kpis($F - $len, $F - 1);
    [$fw, $fp] = sfilter();
    // time series: hourly for a single day, daily otherwise
    $hourly = $days <= 1;
    $fmt = $hourly ? '%Y-%m-%d %H:00' : '%Y-%m-%d';
    $series = q("SELECT strftime('$fmt', started, 'unixepoch', '+6 hours') k, COUNT(*) sessions, COUNT(DISTINCT visitor_id) visitors, SUM(pageviews) pageviews, SUM(converted) conversions
                 FROM sessions s WHERE started BETWEEN ? AND ? $fw GROUP BY k ORDER BY k", array_merge([$F, $T], $fp));
    $lead_series = q("SELECT strftime('$fmt', ts, 'unixepoch', '+6 hours') k, COUNT(*) n FROM leads WHERE ts BETWEEN ? AND ? GROUP BY k", [$F, $T]);
    $top = fn($col, $lim = 6) => q("SELECT COALESCE(NULLIF($col,''),'Unknown') k, COUNT(*) n FROM sessions s WHERE started BETWEEN ? AND ? $fw GROUP BY k ORDER BY n DESC LIMIT $lim", array_merge([$F, $T], $fp));
    $pages = q("SELECT p.path k, COUNT(*) n FROM pageviews p JOIN sessions s ON s.id=p.session_id WHERE p.ts BETWEEN ? AND ? $fw GROUP BY p.path ORDER BY n DESC LIMIT 6", array_merge([$F, $T], $fp));
    $live = (int)q1('SELECT COUNT(*) FROM sessions WHERE last_seen >= ?', [time() - 300]);
    $leads = q('SELECT id, ts, store, email, phone, country, channel, source, status FROM leads ORDER BY ts DESC LIMIT 6');
    json_out(compact('cur', 'prev', 'series', 'lead_series', 'hourly', 'pages', 'live', 'leads') + [
        'channels' => $top('channel'), 'countries' => $top('country'), 'devices' => $top('device', 4), 'from' => $F, 'to' => $T,
    ]);
}

case 'realtime': {
    $since = time() - 300;
    $rows = q("SELECT s.id, s.visitor_id, s.country, s.channel, s.source, s.device, s.browser, s.os, s.landing, s.exit_path current, s.pageviews, s.duration, s.started, s.last_seen, s.is_new, s.converted
               FROM sessions s WHERE s.last_seen >= ? ORDER BY s.last_seen DESC LIMIT 100", [$since]);
    $last30 = q("SELECT strftime('%H:%M', ts, 'unixepoch', '+6 hours') k, COUNT(*) n FROM pageviews WHERE ts >= ? GROUP BY k ORDER BY k", [time() - 1800]);
    $feed = q("SELECT 'view' type, p.ts, p.path detail, s.country, s.id sid FROM pageviews p JOIN sessions s ON s.id=p.session_id WHERE p.ts >= ?
               UNION ALL SELECT 'event', e.ts, e.name || ': ' || e.label, s.country, s.id FROM events e JOIN sessions s ON s.id=e.session_id WHERE e.ts >= ? AND e.name NOT IN ('nav_click')
               ORDER BY ts DESC LIMIT 40", [time() - 1800, time() - 1800]);
    json_out(['active' => $rows, 'last30' => $last30, 'feed' => $feed, 'now' => time()]);
}

case 'pages': {
    [$fw, $fp] = sfilter();
    $rows = q("SELECT p.path, MAX(p.title) title, COUNT(*) views, COUNT(DISTINCT p.visitor_id) visitors, COUNT(DISTINCT p.session_id) sessions,
                      ROUND(AVG(p.duration)) avg_time, ROUND(AVG(p.scroll)) avg_scroll,
                      SUM(CASE WHEN p.seq=1 THEN 1 ELSE 0 END) entrances,
                      SUM(CASE WHEN s.exit_path=p.path AND p.seq=s.pageviews THEN 1 ELSE 0 END) exits
               FROM pageviews p JOIN sessions s ON s.id=p.session_id
               WHERE p.ts BETWEEN ? AND ? $fw GROUP BY p.path ORDER BY views DESC", array_merge([$F, $T], $fp));
    $landing = q("SELECT landing k, COUNT(*) n, ROUND(AVG(CASE WHEN pageviews<=1 THEN 100.0 ELSE 0 END)) bounce, SUM(converted) conv FROM sessions s WHERE started BETWEEN ? AND ? $fw GROUP BY landing ORDER BY n DESC LIMIT 20", array_merge([$F, $T], $fp));
    $exits = q("SELECT exit_path k, COUNT(*) n FROM sessions s WHERE started BETWEEN ? AND ? $fw GROUP BY exit_path ORDER BY n DESC LIMIT 20", array_merge([$F, $T], $fp));
    $flows = q("SELECT a.path f, b.path t, COUNT(*) n FROM pageviews a JOIN pageviews b ON b.session_id=a.session_id AND b.seq=a.seq+1
                JOIN sessions s ON s.id=a.session_id WHERE a.ts BETWEEN ? AND ? $fw GROUP BY f, t ORDER BY n DESC LIMIT 15", array_merge([$F, $T], $fp));
    json_out(compact('rows', 'landing', 'exits', 'flows'));
}

case 'sources': {
    [$fw, $fp] = sfilter();
    $base = "FROM sessions s WHERE started BETWEEN ? AND ? $fw";
    $args = array_merge([$F, $T], $fp);
    $agg = "COUNT(*) sessions, COUNT(DISTINCT visitor_id) visitors, ROUND(AVG(duration)) avg_time, ROUND(AVG(pageviews),1) pps,
            ROUND(AVG(CASE WHEN pageviews<=1 THEN 100.0 ELSE 0 END)) bounce, SUM(converted) conversions";
    json_out([
        'channels' => q("SELECT channel k, $agg $base GROUP BY channel ORDER BY sessions DESC", $args),
        'sources' => q("SELECT channel, source k, $agg $base GROUP BY channel, source ORDER BY sessions DESC LIMIT 50", $args),
        'ai' => q("SELECT source k, $agg $base AND channel='AI assistant' GROUP BY source ORDER BY sessions DESC", $args),
        'referrers' => q("SELECT ref_domain k, $agg $base AND ref_domain<>'' GROUP BY ref_domain ORDER BY sessions DESC LIMIT 50", $args),
        'campaigns' => q("SELECT utm_source, utm_medium, utm_campaign, utm_content, utm_term, $agg $base AND (utm_source<>'' OR utm_campaign<>'') GROUP BY utm_source, utm_medium, utm_campaign, utm_content, utm_term ORDER BY sessions DESC LIMIT 50", $args),
        'full_refs' => q("SELECT referrer k, COUNT(*) n $base AND referrer<>'' GROUP BY referrer ORDER BY n DESC LIMIT 30", $args),
    ]);
}

case 'geo': {
    [$fw, $fp] = sfilter();
    json_out([
        'countries' => q("SELECT COALESCE(NULLIF(country,''),'??') k, COUNT(*) sessions, COUNT(DISTINCT visitor_id) visitors, SUM(pageviews) pageviews,
                          ROUND(AVG(duration)) avg_time, ROUND(AVG(CASE WHEN pageviews<=1 THEN 100.0 ELSE 0 END)) bounce, SUM(converted) conversions
                          FROM sessions s WHERE started BETWEEN ? AND ? $fw GROUP BY k ORDER BY sessions DESC", array_merge([$F, $T], $fp)),
        'timezones' => q("SELECT tz k, COUNT(*) n FROM sessions s WHERE started BETWEEN ? AND ? $fw AND tz<>'' GROUP BY tz ORDER BY n DESC LIMIT 25", array_merge([$F, $T], $fp)),
        'langs' => q("SELECT lang k, COUNT(*) n FROM sessions s WHERE started BETWEEN ? AND ? $fw AND lang<>'' GROUP BY lang ORDER BY n DESC LIMIT 20", array_merge([$F, $T], $fp)),
        'leads' => q('SELECT COALESCE(NULLIF(country,\'\'),\'??\') k, COUNT(*) n FROM leads WHERE ts BETWEEN ? AND ? GROUP BY k ORDER BY n DESC', [$F, $T]),
    ]);
}

case 'tech': {
    [$fw, $fp] = sfilter();
    $g = fn($c) => q("SELECT COALESCE(NULLIF($c,''),'Unknown') k, COUNT(*) n, ROUND(AVG(duration)) avg_time, SUM(converted) conversions FROM sessions s WHERE started BETWEEN ? AND ? $fw GROUP BY k ORDER BY n DESC LIMIT 20", array_merge([$F, $T], $fp));
    json_out(['device' => $g('device'), 'browser' => $g('browser'), 'os' => $g('os'), 'screen' => $g('screen'),
        'newret' => q("SELECT CASE WHEN is_new=1 THEN 'New' ELSE 'Returning' END k, COUNT(*) n, ROUND(AVG(duration)) avg_time, SUM(converted) conversions FROM sessions s WHERE started BETWEEN ? AND ? $fw GROUP BY k", array_merge([$F, $T], $fp))]);
}

case 'time': {
    [$fw, $fp] = sfilter();
    json_out([
        'heat' => q("SELECT CAST(strftime('%w', started, 'unixepoch', '+6 hours') AS INT) d, CAST(strftime('%H', started, 'unixepoch', '+6 hours') AS INT) h, COUNT(*) n
                     FROM sessions s WHERE started BETWEEN ? AND ? $fw GROUP BY d, h", array_merge([$F, $T], $fp)),
        'duration' => q("SELECT CASE WHEN duration<10 THEN '0–10s' WHEN duration<30 THEN '10–30s' WHEN duration<60 THEN '30–60s'
                         WHEN duration<180 THEN '1–3 min' WHEN duration<600 THEN '3–10 min' ELSE '10+ min' END k, COUNT(*) n,
                         MIN(duration) o FROM sessions s WHERE started BETWEEN ? AND ? $fw GROUP BY k ORDER BY o", array_merge([$F, $T], $fp)),
        'depth' => q("SELECT CASE WHEN pageviews>=6 THEN '6+' ELSE CAST(pageviews AS TEXT) END k, COUNT(*) n, MIN(pageviews) o FROM sessions s WHERE started BETWEEN ? AND ? $fw GROUP BY k ORDER BY o", array_merge([$F, $T], $fp)),
        'freq' => q("SELECT CASE WHEN sessions>=5 THEN '5+' ELSE CAST(sessions AS TEXT) END k, COUNT(*) n, MIN(sessions) o FROM visitors WHERE last_seen BETWEEN ? AND ? GROUP BY k ORDER BY o", [$F, $T]),
    ]);
}

case 'events': {
    [$fw, $fp] = sfilter();
    json_out([
        'names' => q("SELECT e.name k, COUNT(*) n, COUNT(DISTINCT e.session_id) sessions FROM events e JOIN sessions s ON s.id=e.session_id WHERE e.ts BETWEEN ? AND ? $fw GROUP BY e.name ORDER BY n DESC", array_merge([$F, $T], $fp)),
        'labels' => q("SELECT e.name, e.label k, COUNT(*) n FROM events e JOIN sessions s ON s.id=e.session_id WHERE e.ts BETWEEN ? AND ? $fw GROUP BY e.name, e.label ORDER BY n DESC LIMIT 80", array_merge([$F, $T], $fp)),
        'scroll' => q("SELECT p.path k, ROUND(AVG(p.scroll)) avg, SUM(CASE WHEN p.scroll>=25 THEN 1 ELSE 0 END) s25, SUM(CASE WHEN p.scroll>=50 THEN 1 ELSE 0 END) s50,
                       SUM(CASE WHEN p.scroll>=75 THEN 1 ELSE 0 END) s75, SUM(CASE WHEN p.scroll>=90 THEN 1 ELSE 0 END) s90, COUNT(*) n
                       FROM pageviews p JOIN sessions s ON s.id=p.session_id WHERE p.ts BETWEEN ? AND ? $fw GROUP BY p.path ORDER BY n DESC", array_merge([$F, $T], $fp)),
    ]);
}

case 'funnel': {
    [$fw, $fp] = sfilter();
    $args = array_merge([$F, $T], $fp);
    $all = (int)q1("SELECT COUNT(*) FROM sessions s WHERE started BETWEEN ? AND ? $fw", $args);
    $more = (int)q1("SELECT COUNT(*) FROM sessions s WHERE started BETWEEN ? AND ? $fw AND pageviews>=2", $args);
    $form_page = (int)q1("SELECT COUNT(DISTINCT s.id) FROM sessions s JOIN pageviews p ON p.session_id=s.id WHERE s.started BETWEEN ? AND ? $fw AND p.path IN ('/','/free-check/')", $args);
    $pricing = (int)q1("SELECT COUNT(DISTINCT s.id) FROM sessions s JOIN pageviews p ON p.session_id=s.id WHERE s.started BETWEEN ? AND ? $fw AND p.path='/pricing/'", $args);
    $start = (int)q1("SELECT COUNT(DISTINCT s.id) FROM sessions s JOIN events e ON e.session_id=s.id WHERE s.started BETWEEN ? AND ? $fw AND e.name='form_start'", $args);
    $submit = (int)q1("SELECT COUNT(*) FROM sessions s WHERE started BETWEEN ? AND ? $fw AND converted=1", $args);
    $by_channel = q("SELECT channel k, COUNT(*) sessions, SUM(converted) conv FROM sessions s WHERE started BETWEEN ? AND ? $fw GROUP BY channel ORDER BY sessions DESC", $args);
    $by_landing = q("SELECT landing k, COUNT(*) sessions, SUM(converted) conv FROM sessions s WHERE started BETWEEN ? AND ? $fw GROUP BY landing ORDER BY sessions DESC LIMIT 10", $args);
    json_out(['steps' => [
        ['All visits', $all], ['Saw a page with the form (Home or Free check)', $form_page],
        ['Started filling the form', $start], ['Submitted the form', $submit]], 'pricing' => $pricing, 'more' => $more,
        'by_channel' => $by_channel, 'by_landing' => $by_landing]);
}

case 'sessions': {
    [$fw, $fp] = sfilter();
    $w = ''; $p = [];
    if (!empty($_GET['conv'])) $w .= ' AND converted=1';
    if (!empty($_GET['new'])) $w .= ' AND is_new=1';
    if (!empty($_GET['q'])) { $w .= ' AND (landing LIKE ? OR exit_path LIKE ? OR source LIKE ? OR referrer LIKE ? OR visitor_id = ?)'; $like = '%' . $_GET['q'] . '%'; array_push($p, $like, $like, $like, $like, $_GET['q']); }
    $page = max(1, (int)($_GET['page'] ?? 1)); $lim = 50; $off = ($page - 1) * $lim;
    $args = array_merge([$F, $T], $fp, $p);
    $total = (int)q1("SELECT COUNT(*) FROM sessions s WHERE started BETWEEN ? AND ? $fw $w", $args);
    $rows = q("SELECT s.*, (SELECT GROUP_CONCAT(path, ' → ') FROM (SELECT path FROM pageviews WHERE session_id=s.id ORDER BY seq)) journey
               FROM sessions s WHERE started BETWEEN ? AND ? $fw $w ORDER BY started DESC LIMIT $lim OFFSET $off", $args);
    foreach ($rows as &$r) unset($r['ip_hash']);
    json_out(['rows' => $rows, 'total' => $total, 'page' => $page, 'pages' => (int)ceil($total / $lim)]);
}

case 'session': {
    $id = (string)($_GET['id'] ?? '');
    if (!valid_id($id)) json_out(['error' => 'bad id'], 400);
    $s = q('SELECT * FROM sessions WHERE id=?', [$id])[0] ?? null;
    if (!$s) json_out(['error' => 'not found'], 404);
    unset($s['ip_hash']);
    $views = q('SELECT ts, path, title, duration, scroll, seq FROM pageviews WHERE session_id=? ORDER BY seq', [$id]);
    $events = q('SELECT ts, path, name, label FROM events WHERE session_id=? ORDER BY ts', [$id]);
    $visitor = q('SELECT * FROM visitors WHERE id=?', [$s['visitor_id']])[0] ?? null;
    $other = q('SELECT id, started, channel, source, pageviews, duration, converted FROM sessions WHERE visitor_id=? AND id<>? ORDER BY started DESC LIMIT 20', [$s['visitor_id'], $id]);
    $leads = q('SELECT id, ts, store, email, status FROM leads WHERE visitor_id=? OR session_id=? ORDER BY ts DESC', [$s['visitor_id'], $id]);
    json_out(compact('s', 'views', 'events', 'visitor', 'other', 'leads'));
}

case 'leads': {
    $w = []; $p = [];
    if (!empty($_GET['status'])) { $w[] = 'status=?'; $p[] = $_GET['status']; }
    if (!empty($_GET['q'])) { $w[] = '(store LIKE ? OR email LIKE ? OR phone LIKE ? OR notes LIKE ? OR admin_notes LIKE ?)'; $l = '%' . $_GET['q'] . '%'; array_push($p, $l, $l, $l, $l, $l); }
    if (empty($_GET['all'])) { $w[] = 'ts BETWEEN ? AND ?'; array_push($p, $F, $T); }
    $where = $w ? 'WHERE ' . implode(' AND ', $w) : '';
    $rows = q("SELECT * FROM leads $where ORDER BY ts DESC LIMIT 500", $p);
    $status = q('SELECT status k, COUNT(*) n, SUM(value) v FROM leads GROUP BY status');
    if (($_GET['format'] ?? '') === 'csv') {
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="pixelpulse-leads-' . date('Y-m-d') . '.csv"');
        $out = fopen('php://output', 'w');
        fputcsv($out, ['Date', 'Store', 'Email', 'Phone', 'Platform', 'Ad spend', 'Problem', 'Setup', 'Notes', 'Country', 'Channel', 'Source', 'Landing page', 'Form page', 'Status', 'Deal value', 'Admin notes']);
        foreach ($rows as $r) {
            $line = [date('Y-m-d H:i', (int)$r['ts']), $r['store'], $r['email'], $r['phone'], $r['platform'], $r['spend'], $r['issue'], $r['setup'], $r['notes'], $r['country'], $r['channel'], $r['source'], $r['landing'], $r['form_page'], $r['status'], $r['value'], $r['admin_notes']];
            fputcsv($out, array_map(fn($x) => preg_match('/^[=+\-@]/', (string)$x) ? "'" . $x : $x, $line));
        }
        exit;
    }
    json_out(compact('rows', 'status'));
}

case 'lead_update': {
    $b = json_decode((string)file_get_contents('php://input'), true) ?: [];
    $id = (int)($b['id'] ?? 0);
    $allowed = ['New', 'Contacted', 'Report sent', 'Audit booked', 'Fix in progress', 'Won', 'Lost'];
    if (!in_array($b['status'] ?? '', $allowed, true)) json_out(['error' => 'status'], 400);
    db()->prepare('UPDATE leads SET status=?, value=?, admin_notes=?, updated=? WHERE id=?')
        ->execute([$b['status'], (float)($b['value'] ?? 0), clip($b['admin_notes'] ?? '', 4000), time(), $id]);
    json_out(['ok' => true]);
}

case 'lead_delete': {
    $b = json_decode((string)file_get_contents('php://input'), true) ?: [];
    db()->prepare('DELETE FROM leads WHERE id=?')->execute([(int)($b['id'] ?? 0)]);
    json_out(['ok' => true]);
}

case 'settings': {
    json_out([
        'retention_days' => (int)setting('retention_days', '365'),
        'db_size' => is_file(PP_DATA . '/pixelpulse.sqlite') ? filesize(PP_DATA . '/pixelpulse.sqlite') : 0,
        'counts' => [
            'sessions' => (int)q1('SELECT COUNT(*) FROM sessions'), 'pageviews' => (int)q1('SELECT COUNT(*) FROM pageviews'),
            'events' => (int)q1('SELECT COUNT(*) FROM events'), 'leads' => (int)q1('SELECT COUNT(*) FROM leads'),
            'visitors' => (int)q1('SELECT COUNT(*) FROM visitors'),
        ],
        'first' => (int)q1('SELECT MIN(started) FROM sessions'),
        'geo' => is_file(PP_DATA . '/geo4.bin'), 'php' => PHP_VERSION,
    ]);
}

case 'settings_save': {
    $b = json_decode((string)file_get_contents('php://input'), true) ?: [];
    if (isset($b['retention_days'])) set_setting('retention_days', (string)max(30, min(3650, (int)$b['retention_days'])));
    if (!empty($b['new_password'])) {
        if (!password_verify((string)($b['current_password'] ?? ''), (string)setting('admin_hash', ''))) json_out(['error' => 'Current password is wrong'], 400);
        if (strlen((string)$b['new_password']) < 10) json_out(['error' => 'Use at least 10 characters'], 400);
        set_setting('admin_hash', password_hash((string)$b['new_password'], PASSWORD_DEFAULT));
    }
    json_out(['ok' => true]);
}

case 'backup': {
    // Download a consistent copy of the whole database (analytics + leads)
    $tmp = tempnam(sys_get_temp_dir(), 'ppb');
    @unlink($tmp);
    db()->exec('VACUUM INTO ' . db()->quote($tmp));
    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="pixelpulse-backup-' . date('Y-m-d-His') . '.sqlite"');
    header('Content-Length: ' . filesize($tmp));
    readfile($tmp); @unlink($tmp); exit;
}

case 'reset_analytics': {
    $b = json_decode((string)file_get_contents('php://input'), true) ?: [];
    if (($b['confirm'] ?? '') !== 'DELETE') json_out(['error' => 'Type DELETE to confirm'], 400);
    $pdo->exec('DELETE FROM pageviews; DELETE FROM events; DELETE FROM sessions; DELETE FROM visitors;');
    $pdo->exec('VACUUM');
    json_out(['ok' => true]);
}

default: json_out(['error' => 'unknown'], 404);
}
