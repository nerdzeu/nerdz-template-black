<?php
// php -S router emulating nginx frontend.conf rewrites (profile "user." / project "name:" URLs).
$uri = rawurldecode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH));
$qs = parse_url($_SERVER['REQUEST_URI'], PHP_URL_QUERY) ?? '';
$root = $_SERVER['DOCUMENT_ROOT'];

if (file_exists($root.$uri) && !is_dir($root.$uri)) {
    return false;
}

$route = function ($script, $param, $m) use ($root, $qs) {
    $_GET = [$param => $m[1]];
    if (isset($m[2]) && $m[2] !== '') {
        if (ctype_digit($m[2])) {
            $_GET['pid'] = $m[2];
        } else {
            $_GET['action'] = $m[2];
        }
    }
    parse_str($qs, $extra);
    $_GET += $extra;
    $_SERVER['SCRIPT_NAME'] = $_SERVER['PHP_SELF'] = '/'.$script;
    $_SERVER['SCRIPT_FILENAME'] = $root.'/'.$script;
    chdir($root);
    require $root.'/'.$script;

    return true;
};

if (preg_match('#^/(.+?)\.(\d+|friends|followers|following|interactions|media)?$#', $uri, $m)) {
    return $route('profile.php', 'id', $m);
}
if (preg_match('#^/(.+?):(\d+|followers|members|interactions)?$#', $uri, $m)) {
    return $route('project.php', 'gid', $m);
}

return false;
