# The game is plain static files, so the image is just a small, unprivileged web server.
# For a fixed version, replace the tag with a digest (image@sha256:...).
FROM nginxinc/nginx-unprivileged:stable-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf

COPY index.html /usr/share/nginx/html/
COPY css /usr/share/nginx/html/css
COPY js /usr/share/nginx/html/js
COPY vendor /usr/share/nginx/html/vendor
COPY assets /usr/share/nginx/html/assets

# Online play uses the connection server next to the game instead of the PeerJS cloud.
COPY docker/net-config.js /usr/share/nginx/html/js/net-config.js

EXPOSE 8080
