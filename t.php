<?php
/**
 * PixelPulse analytics collector. assets/track.js sends small JSON beacons here.
 * Types: pv (page view), hb (heartbeat: time on page + scroll), ev (event).
 */
declare(strict_types=1);
require __DIR__ . '/app/bootstrap.php';

header('Cache-Control: no-store');
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(405); exit; }

// Only accept beacons from this site
$host = $_SERVER['HTTP_HOST'] ?? '';
$origin = $_SERVER['HTTP_ORIGIN'] ?? ($_SERVER['HTTP_REFERER'] ?? '');
if ($origin !== '' && parse_url($origin, PHP_URL_HOST) !== parse_url('http://' . $host, PHP_URL_HOST)) { http_response_code(403); exit; }

$ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
if (is_bot($ua)) { http_response_code(204); exit; }

$raw = file_get_contents('php://input', false, null, 0, 8192);
$d = json_decode((string)$raw, true);
if (!is_array($d) || !valid_id($d['s'] ?? null) || !valid_id($d['v'] ?? null)) { http_response_code(400); exit; }

$pdo = db();
$now = time();
$sid = $d['s']; $vid = $d['v'];
$type = $d['t'] ?? '';

try {
    if ($type === 'pv') {
        if (!valid_id($d['p'] ?? null)) { http_response_code(400); exit; }
        $path = clip($d['path'] ?? '/', 300);
        $title = clip($d['title'] ?? '', 200);
        $pdo->beginTransaction();

        $exists = $pdo->prepare('SELECT pageviews FROM sessions WHERE id=?');
        $exists->execute([$sid]);
        $pvCount = $exists->fetchColumn();

        if ($pvCount === false) {
            // New session: work out source, country and device once
            $ip = client_ip();
            $country = geo_country($ip);
            [$device, $browser, $os] = parse_ua($ua);
            $ref = clip($d['ref'] ?? '', 500);
            $refHost = $ref ? (string)parse_url($ref, PHP_URL_HOST) : '';
            if ($refHost === parse_url('http://' . $host, PHP_URL_HOST)) { $ref = ''; $refHost = ''; }
            $utm = [];
            foreach (['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as $k) $utm[$k] = clip($d[$k] ?? '', 150);
            if (!empty($d['fbclid']) && $utm['utm_source'] === '') { $utm['utm_source'] = 'facebook'; }
            if (!empty($d['gclid']) && $utm['utm_medium'] === '') { $utm['utm_source'] = $utm['utm_source'] ?: 'google'; $utm['utm_medium'] = 'cpc'; }
            [$channel, $source] = classify_source($refHost, $utm);

            $v = $pdo->prepare('SELECT sessions FROM visitors WHERE id=?'); $v->execute([$vid]);
            $isNew = $v->fetchColumn() === false ? 1 : 0;
            if ($isNew) {
                $pdo->prepare('INSERT INTO visitors(id,first_seen,last_seen,sessions,country,first_channel,first_source,first_landing) VALUES(?,?,?,?,?,?,?,?)')
                    ->execute([$vid, $now, $now, 1, $country, $channel, $source, $path]);
            } else {
                $pdo->prepare('UPDATE visitors SET last_seen=?, sessions=sessions+1, country=COALESCE(NULLIF(?,\'\'),country) WHERE id=?')->execute([$now, $country, $vid]);
            }
            $pdo->prepare('INSERT INTO sessions(id,visitor_id,started,last_seen,country,ip_hash,referrer,ref_domain,channel,source,utm_source,utm_medium,utm_campaign,utm_term,utm_content,landing,exit_path,device,browser,os,screen,lang,tz,pageviews,duration,is_new)
                           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?)')
                ->execute([$sid, $vid, $now, $now, $country, ip_hash($ip), $ref, $refHost, $channel, $source,
                    $utm['utm_source'], $utm['utm_medium'], $utm['utm_campaign'], $utm['utm_term'], $utm['utm_content'],
                    $path, $path, $device, $browser, $os, clip($d['sc'] ?? '', 20), clip($d['lang'] ?? '', 20), clip($d['tz'] ?? '', 60), $isNew]);
            $pvCount = 0;
        }
        $pdo->prepare('INSERT OR IGNORE INTO pageviews(id,session_id,visitor_id,ts,path,title,seq) VALUES(?,?,?,?,?,?,?)')
            ->execute([$d['p'], $sid, $vid, $now, $path, $title, (int)$pvCount + 1]);
        $pdo->prepare('UPDATE sessions SET pageviews=pageviews+1, last_seen=?, exit_path=? WHERE id=?')
            ->execute([$now, $path, $sid]);
        $pdo->commit();
    } elseif ($type === 'hb') {
        if (!valid_id($d['p'] ?? null)) { http_response_code(400); exit; }
        $dur = max(0, min(3600, (int)($d['d'] ?? 0)));
        $scroll = max(0, min(100, (int)($d['sp'] ?? 0)));
        $pdo->prepare('UPDATE pageviews SET duration=MAX(duration,?), scroll=MAX(scroll,?) WHERE id=? AND session_id=?')
            ->execute([$dur, $scroll, $d['p'], $sid]);
        // Session time = sum of engaged time on its pages
        $pdo->prepare('UPDATE sessions SET last_seen=?, duration=(SELECT COALESCE(SUM(duration),0) FROM pageviews WHERE session_id=?) WHERE id=?')
            ->execute([$now, $sid, $sid]);
    } elseif ($type === 'ev') {
        $name = clip($d['n'] ?? '', 40);
        if ($name === '' || !preg_match('/^[a-z0-9_]+$/', $name)) { http_response_code(400); exit; }
        $pdo->prepare('INSERT INTO events(session_id,visitor_id,ts,path,name,label) VALUES(?,?,?,?,?,?)')
            ->execute([$sid, $vid, $now, clip($d['path'] ?? '', 300), $name, clip($d['l'] ?? '', 200)]);
        $pdo->prepare('UPDATE sessions SET last_seen=? WHERE id=?')->execute([$now, $sid]);
    }
} catch (Throwable $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log('PixelPulse t.php: ' . $e->getMessage());
}
http_response_code(204);
