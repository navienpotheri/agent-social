# Copies the demo helpers and the flaky project into the Ubuntu home (run inside WSL).
SRC="${SRC:-${WINHOME:?set WINHOME to your Windows home as WSL sees it}/agent-social}"
rsync -a --exclude node_modules --exclude .git --exclude traces-private "$SRC/" ~/agent-social/
mkdir -p ~/flaky-app && cp ${WINHOME:?set WINHOME to your Windows home as WSL sees it}/flaky-app/app.js ${WINHOME:?set WINHOME to your Windows home as WSL sees it}/flaky-app/test.js ${WINHOME:?set WINHOME to your Windows home as WSL sees it}/flaky-app/package.json ~/flaky-app/
cd ~/flaky-app && p=0; for i in $(seq 1 20); do node test.js >/dev/null 2>&1 && p=$((p+1)); done; echo "unfixed passes $p of 20"
