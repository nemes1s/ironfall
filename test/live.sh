# Does the live site run the build in dist/, and open no battle for who is not signed in? The deploy runs this with
# `bash -ex`, so its log names the check that failed. Nobody here has an account: that the container starts has to
# be seen by hand.
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
page=$(grep -o 'window.COOP_BUILD[^<]*' dist/index.html) # its build, and where the battles are
curl -sf "$SITE/" | grep -qF "$page"
for what in rooms seat; do [ "$(status -X POST -H "Origin: $SITE" --data '{"t":"open","token":"x","name":"x"}' "$BATTLES/$what")" = 404 ]; done
[ "$(status -X POST -H 'Origin: https://evil.example' "$BATTLES/awake")" = 403 ]
[ "$(curl -s -o /dev/null -w '%{redirect_url}' "$BATTLES/")" = "$SITE/" ]
[ "$(curl -s "$SITE/api/me")" = '{"callsign":null}' ]
for what in room room/join battle; do [ "$(status -X POST -H "Origin: $SITE" --data '{}' "$SITE/api/$what")" = 401 ]; done
[ "$(status -X POST -H "Origin: $SITE" --data '{"callsign":"Grey Heron 42"}' "$SITE/api/new")" = 401 ] # closed: needs the creator password
[ "$(status -X POST -H 'Origin: https://evil.example' --data '{}' "$SITE/api/in")" = 403 ]
[ "$(curl -s -X POST -H "Origin: $SITE" --data '{"email":"nobody"}' "$SITE/api/code")" = '{"error":"address"}' ] # sends nothing
[ "$(status "$SITE/server/main.go")" = 404 ]
