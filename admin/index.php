<?php
declare(strict_types=1);
require __DIR__ . '/auth.php';

$hash = (string)setting('admin_hash', '');
$error = '';

// Log out
if (isset($_GET['logout'])) { $_SESSION = []; session_destroy(); header('Location: ./'); exit; }

// First run: create the admin password
if ($hash === '' && $_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['new_password'])) {
    $pw = (string)$_POST['new_password'];
    if (strlen($pw) < 10) $error = 'Use at least 10 characters.';
    elseif ($pw !== (string)($_POST['confirm'] ?? '')) $error = 'The two passwords do not match.';
    else {
        set_setting('admin_hash', password_hash($pw, PASSWORD_DEFAULT));
        session_regenerate_id(true);
        $_SESSION['pp_ok'] = 1; $_SESSION['pp_seen'] = time();
        header('Location: ./'); exit;
    }
}

// Log in
if ($hash !== '' && $_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['password'])) {
    if (too_many_attempts()) $error = 'Too many attempts. Try again in 15 minutes.';
    elseif (password_verify((string)$_POST['password'], $hash)) {
        session_regenerate_id(true);
        $_SESSION['pp_ok'] = 1; $_SESSION['pp_seen'] = time();
        header('Location: ./'); exit;
    } else { record_attempt(); $error = 'Wrong password.'; }
}

$logged = is_logged_in();
$csrf = $logged ? csrf_token() : '';
?><!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow">
<title>PixelPulse Admin</title>
<link rel="icon" href="../favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800&family=Inter:wght@400;500;600;700&family=Instrument+Serif:ital@1&display=swap" rel="stylesheet">
<link rel="stylesheet" href="admin.css?v=4">
</head>
<body>
<script>try{localStorage.setItem('pp_ignore','1')}catch(e){}</script>
<?php if (!$logged): ?>
<main class="login">
  <div class="login-card">
    <div class="brand"><svg viewBox="0 0 36 36" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5a0099"/><stop offset=".5" stop-color="#8f00ff"/><stop offset="1" stop-color="#c07fff"/></linearGradient></defs><rect width="36" height="36" rx="11" fill="url(#lg)"/><path d="M6 19h6l3-8 5 14 3-6h7" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span><b>PixelPulse</b><small>Admin</small></span></div>
    <?php if ($hash === ''): ?>
      <h1>Create your admin password</h1>
      <p class="muted">First time here. Choose a strong password (10+ characters). You'll use it to open this dashboard.</p>
      <form method="post">
        <label for="np">New password</label><input id="np" name="new_password" type="password" autocomplete="new-password" minlength="10" required>
        <label for="cp">Confirm password</label><input id="cp" name="confirm" type="password" autocomplete="new-password" minlength="10" required>
        <?php if ($error): ?><p class="alert"><?= htmlspecialchars($error) ?></p><?php endif; ?>
        <button class="btn">Create & open dashboard</button>
      </form>
    <?php else: ?>
      <h1>Welcome back</h1>
      <p class="muted">Log in to see your visitors, traffic sources and leads.</p>
      <form method="post">
        <label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
        <?php if ($error): ?><p class="alert"><?= htmlspecialchars($error) ?></p><?php endif; ?>
        <button class="btn">Log in</button>
      </form>
    <?php endif; ?>
  </div>
</main>
<?php else: ?>
<div class="app">
  <aside class="side">
    <div class="brand"><svg viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="11" fill="#8f00ff"/><path d="M6 19h6l3-8 5 14 3-6h7" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span><b>PixelPulse</b><small>Analytics &amp; leads</small></span></div>
    <nav id="menu" aria-label="Dashboard sections"></nav>
    <div class="side-foot">
      <a href="../" target="_blank" rel="noopener">View site ↗</a>
      <a href="?logout=1">Log out</a>
    </div>
  </aside>
  <div class="main">
    <header class="bar">
      <div>
        <h1 id="title">Overview</h1>
        <p id="subtitle" class="muted"></p>
      </div>
      <div class="controls" id="controls">
        <div class="seg" id="ranges" role="group" aria-label="Date range"></div>
        <label class="dates"><span class="sr">From</span><input type="date" id="from"></label>
        <label class="dates"><span class="sr">To</span><input type="date" id="to"></label>
      </div>
    </header>
    <div id="filters" class="filters"></div>
    <section id="view" aria-live="polite"></section>
  </div>
</div>
<script>window.PP={csrf:<?= json_encode($csrf) ?>};</script>
<script src="admin.js?v=4"></script>
<?php endif; ?>
</body>
</html>
