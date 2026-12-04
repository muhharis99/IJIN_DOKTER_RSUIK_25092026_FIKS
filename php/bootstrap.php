<?php
function rsuik_env($key, $default = null) {
    static $loaded = false;
    static $values = [];
    if (!$loaded) {
        $loaded = true;
        $envPath = dirname(__DIR__) . DIRECTORY_SEPARATOR . '.env';
        if (is_file($envPath) && is_readable($envPath)) {
            foreach (file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
                $line = trim((string)$line);
                if ($line === '' || $line[0] === '#') continue;
                if (strpos($line, 'export ') === 0) $line = substr($line, 7);
                if (!preg_match('/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/', $line, $m)) continue;
                $name = $m[1];
                $raw = trim($m[2]);
                if (strlen($raw) >= 2 && (($raw[0] === '"' && substr($raw, -1) === '"') || ($raw[0] === "'" && substr($raw, -1) === "'"))) {
                    $raw = substr($raw, 1, -1);
                } else {
                    $raw = preg_replace('/\s+#.*$/', '', $raw);
                }
                $values[$name] = $raw;
                if (getenv($name) === false) putenv($name . '=' . $raw);
                if (!isset($_ENV[$name])) $_ENV[$name] = $raw;
            }
        }
    }
    $value = getenv($key);
    if ($value !== false && $value !== '') return $value;
    return array_key_exists($key, $values) ? $values[$key] : $default;
}

function rsuik_abort($status, $message, $json = false) {
    http_response_code($status);
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('X-Content-Type-Options: nosniff');
    if ($json) {
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['success' => false, 'message' => $message], JSON_UNESCAPED_UNICODE);
    } else {
        header('Content-Type: text/plain; charset=utf-8');
        echo $message;
    }
    exit;
}

function rsuik_admin_accounts() {
    $accounts = [];
    $labUser = (string)rsuik_env('GATEWAY_LAB_USERNAME', '');
    $labPass = (string)rsuik_env('GATEWAY_LAB_PASSWORD', '');
    if ($labUser !== '' && $labPass !== '') {
        $accounts[] = ['username' => $labUser, 'password' => $labPass, 'role' => 'LAB'];
    }
    $edpUser = (string)rsuik_env('GATEWAY_EDP_USERNAME', rsuik_env('GATEWAY_ADMIN_USERNAME', ''));
    $edpPass = (string)rsuik_env('GATEWAY_EDP_PASSWORD', rsuik_env('GATEWAY_ADMIN_PASSWORD', ''));
    if ($edpUser !== '' && $edpPass !== '') {
        $accounts[] = ['username' => $edpUser, 'password' => $edpPass, 'role' => 'EDP'];
    }
    return $accounts;
}

function rsuik_require_admin($json = false) {
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: same-origin');

    if (strtolower((string)rsuik_env('GATEWAY_ADMIN_ENABLED', 'true')) === 'false') {
        rsuik_abort(404, 'Dashboard admin dinonaktifkan.', $json);
    }
    $accounts = rsuik_admin_accounts();
    if (!$accounts) rsuik_abort(503, 'Akun LAB/EDP belum dikonfigurasi pada .env.', $json);

    $https = (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
        || (strtolower((string)rsuik_env('TRUST_PROXY', 'false')) === 'true'
            && strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https');
    $allowHttp = strtolower((string)rsuik_env('GATEWAY_ALLOW_INSECURE_HTTP', 'false')) === 'true';
    $remote = strtolower((string)($_SERVER['REMOTE_ADDR'] ?? ''));
    $loopback = in_array($remote, ['127.0.0.1', '::1'], true);
    if (!$https && !$allowHttp && !$loopback) {
        rsuik_abort(426, 'HTTPS wajib digunakan untuk mengakses dashboard.', $json);
    }

    $authUser = $_SERVER['PHP_AUTH_USER'] ?? '';
    $authPass = $_SERVER['PHP_AUTH_PW'] ?? '';
    if (($authUser === '' || $authPass === '') && function_exists('getallheaders')) {
        $headers = getallheaders();
        $authorization = $headers['Authorization'] ?? $headers['authorization'] ?? '';
        if (stripos($authorization, 'Basic ') === 0) {
            $decoded = base64_decode(substr($authorization, 6), true);
            if ($decoded !== false && strpos($decoded, ':') !== false) {
                list($authUser, $authPass) = explode(':', $decoded, 2);
            }
        }
    }

    $role = null;
    foreach ($accounts as $account) {
        if (hash_equals($account['username'], (string)$authUser)
            && hash_equals($account['password'], (string)$authPass)) {
            $role = $account['role'];
            break;
        }
    }
    if ($role === null) {
        header('WWW-Authenticate: Basic realm="RSUIK WhatsApp Gateway", charset="UTF-8"');
        rsuik_abort(401, 'Autentikasi diperlukan.', $json);
    }
    $GLOBALS['RSUIK_ADMIN_ROLE'] = $role;
}

function rsuik_require_role($allowedRoles, $json = false) {
    $role = strtoupper((string)($GLOBALS['RSUIK_ADMIN_ROLE'] ?? ''));
    $allowedRoles = array_map('strtoupper', (array)$allowedRoles);
    if (!in_array($role, $allowedRoles, true)) {
        rsuik_abort(403, 'Anda tidak memiliki hak akses untuk halaman ini.', $json);
    }
}

function rsuik_db_connect($databaseOverride = null) {
    $host = (string)rsuik_env('WA_DB_HOST', '192.168.0.33');
    $user = (string)rsuik_env('WA_DB_USER', '');
    $password = (string)rsuik_env('WA_DB_PASSWORD', '');
    $database = (string)($databaseOverride ?: rsuik_env('WA_DB_NAME', 'rsiklaten'));
    $port = (int)rsuik_env('WA_DB_PORT', '3306');
    if ($host === '' || $user === '' || $password === '' || $database === '') {
        throw new RuntimeException('Konfigurasi database belum lengkap.');
    }
    mysqli_report(MYSQLI_REPORT_OFF);
    $connection = @mysqli_connect($host, $user, $password, $database, $port);
    if (!$connection) throw new RuntimeException('Koneksi database tidak tersedia.');
    if (!mysqli_set_charset($connection, 'utf8mb4')) {
        mysqli_close($connection);
        throw new RuntimeException('Charset database tidak dapat disiapkan.');
    }
    return $connection;
}
