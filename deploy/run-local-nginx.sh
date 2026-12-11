#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p logs
mime_types=${NGINX_MIME_TYPES:-/etc/nginx/mime.types}
port=${SEATBOOKING_HTTP_PORT:-3000}
sed "s|/srv/seatbooking|$PWD|g" deploy/nginx-locations.conf > logs/nginx-locations.conf
cat > logs/nginx.conf <<CONFIG
pid logs/seatbooking-nginx.pid;
error_log stderr warn;
events {}
http {
    include "$mime_types";
    include "$PWD/deploy/nginx-upstreams.conf";
    client_body_temp_path logs/client-body;
    proxy_temp_path logs/proxy;
    server {
        listen 127.0.0.1:$port;
        include "$PWD/logs/nginx-locations.conf";
    }
}
CONFIG
exec nginx -p "$PWD/" -c logs/nginx.conf -g 'daemon off;'
