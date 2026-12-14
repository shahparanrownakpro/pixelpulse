<?php
/*
 * PixelPulse – lead form handler.
 * Saves each request to the database (visible in the private dashboard), keeps a CSV backup,
 * and emails you a notification.
 *
 * SETUP: change these two lines.
 *   TO_EMAIL   – where you want to receive new leads
 *   FROM_EMAIL – an address on your own domain (create it in Hostinger → Emails for shahparanrownak.net),
 *                otherwise notifications may land in spam
 */
declare(strict_types=1);
const TO_EMAIL   = 'shahparanrownak@gmail.com';
const FROM_EMAIL = 'no-reply@shahparanrownak.net';

require __DIR__ . '/app/bootstrap.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') { header('Location: /'); exit; }

// Honeypot: bots fill the hidden "website" field, people don't
if (!empty($_POST['website'])) { header('Location: /thank-you.html'); exit; }

function f(string $k, int $max = 200): string {
    $v = trim((string)($_POST[$k] ?? ''));
    $v = str_replace(["\r", "\n"], ' ', $v);
    return mb_substr($v, 0, $max);
}

$store = f('store'); $email = f('email');
// Phone: country code from the dropdown ("US:+1") + the local number
$cc = f('cc', 12);
$dial = preg_match('/^[A-Z]{2}:\+(\d{1,4})$/', $cc, $m) ? $m[1] : '';
$digits = preg_replace('/\D+/', '', f('phone', 30));
if ($dial !== '' && str_starts_with($digits, $dial) && strlen($digits) > 10) $digits = substr($digits, strlen($dial)); // they typed the code too
$digits = ltrim($digits, '0') ?: $digits;
$phone = ($dial !== '' && strlen($digits) >= 5 && strlen($digits) <= 15) ? "+$dial $digits" : '';
if (!filter_var($email, FILTER_VALIDATE_EMAIL) || !filter_var($store, FILTER_VALIDATE_URL) || $phone === '') {
    header('Location: /free-check/?error=1#audit'); exit;
}
$lead = [
    'store' => $store, 'email' => $email, 'platform' => f('platform', 40), 'spend' => f('spend', 40),
    'issue' => f('issue', 80), 'setup' => f('setup', 80), 'notes' => f('notes', 1000), 'phone' => $phone,
];
$sid = f('pp_sid', 40); $vid = f('pp_vid', 40); $page = f('pp_page', 200);
$ip = client_ip();
$country = geo_country($ip);

// Where did this lead come from? Use the session the tracker recorded.
$channel = ''; $source = ''; $landing = '';
try {
    $pdo = db();
    if (valid_id($sid)) {
        $st = $pdo->prepare('SELECT channel, source, landing, country FROM sessions WHERE id=?');
        $st->execute([$sid]);
        if ($s = $st->fetch()) { [$channel, $source, $landing] = [$s['channel'], $s['source'], $s['landing']]; $country = $country ?: $s['country']; }
        $pdo->prepare('UPDATE sessions SET converted=1 WHERE id=?')->execute([$sid]);
    }
    if (valid_id($vid) && $channel === '') {
        $st = $pdo->prepare('SELECT first_channel, first_source, first_landing FROM visitors WHERE id=?');
        $st->execute([$vid]);
        if ($v = $st->fetch()) { [$channel, $source, $landing] = [$v['first_channel'], $v['first_source'], $v['first_landing']]; }
    }
    $pdo->prepare('INSERT INTO leads(ts,store,email,platform,spend,issue,setup,notes,phone,ip,country,session_id,visitor_id,channel,source,landing,form_page,updated)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        ->execute([time(), $lead['store'], $lead['email'], $lead['platform'], $lead['spend'], $lead['issue'], $lead['setup'], $lead['notes'], $lead['phone'],
            $ip, $country, valid_id($sid) ? $sid : null, valid_id($vid) ? $vid : null, $channel, $source, $landing, $page, time()]);
} catch (Throwable $e) {
    error_log('PixelPulse send.php: ' . $e->getMessage());
}

// CSV backup
$fh = @fopen(PP_DATA . '/leads-backup.csv', 'a');
if ($fh) {
    $row = array_map(fn($x) => preg_match('/^[=+\-@]/', (string)$x) ? "'" . $x : $x,
        [date('c'), ...array_values($lead), $country, $channel, $source]);
    fputcsv($fh, $row); fclose($fh);
}

// Email notification
$subject = "New PixelPulse lead: $store";
$body = "New free tracking check request\n\n"
      . "Store:    {$lead['store']}\nEmail:    {$lead['email']}\nPhone:    {$lead['phone']}\nWhatsApp: https://wa.me/" . preg_replace('/\D/', '', $lead['phone']) . "\nPlatform: {$lead['platform']}\n"
      . "Ad spend: {$lead['spend']}\nProblem:  {$lead['issue']}\nSetup:    {$lead['setup']}\nNotes:    {$lead['notes']}\n\n"
      . "Country:  $country\nSource:   $channel / $source\nLanded on: $landing\n"
      . "Time:     " . date('Y-m-d H:i') . "\n\nOpen dashboard: https://" . ($_SERVER['HTTP_HOST'] ?? '') . "/pixelloadkori/#leads\n";
$headers = "From: PixelPulse <" . FROM_EMAIL . ">\r\nReply-To: {$lead['email']}\r\nContent-Type: text/plain; charset=UTF-8\r\n";
@mail(TO_EMAIL, $subject, $body, $headers);

header('Location: /thank-you.html');
exit;
