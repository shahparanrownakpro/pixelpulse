<?php
declare(strict_types=1);
require __DIR__ . '/../app/bootstrap.php';

session_name('pp_admin');
session_set_cookie_params([
    'lifetime' => 0, 'path' => rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/pixelloadkori/x')), '/') . '/', 'httponly' => true, 'samesite' => 'Strict',
    'secure' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https'),
]);
session_start();

header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('X-Robots-Tag: noindex, nofollow');

const SESSION_TTL = 60 * 60 * 12; // stay logged in for 12 hours of activity

function is_logged_in(): bool {
    if (empty($_SESSION['pp_ok'])) return false;
    if (time() - (int)($_SESSION['pp_seen'] ?? 0) > SESSION_TTL) { $_SESSION = []; return false; }
    $_SESSION['pp_seen'] = time();
    return true;
}

function csrf_token(): string {
    if (empty($_SESSION['pp_csrf'])) $_SESSION['pp_csrf'] = bin2hex(random_bytes(16));
    return $_SESSION['pp_csrf'];
}

function too_many_attempts(): bool {
    $h = ip_hash(client_ip());
    db()->prepare('DELETE FROM login_attempts WHERE ts < ?')->execute([time() - 900]);
    $st = db()->prepare('SELECT COUNT(*) FROM login_attempts WHERE ip_hash=?');
    $st->execute([$h]);
    return (int)$st->fetchColumn() >= 6;
}
function record_attempt(): void {
    db()->prepare('INSERT INTO login_attempts(ip_hash, ts) VALUES(?, ?)')->execute([ip_hash(client_ip()), time()]);
}
