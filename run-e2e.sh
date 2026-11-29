#!/bin/bash
# Start the dev server on :4321 (if not already running), then run Playwright.
set -u
cd "$(dirname "$0")"

# Kill any stale dev servers on :4321
for pid in $(pgrep -f "vite dev --port 4321" 2>/dev/null); do kill "$pid" 2>/dev/null; done
sleep 1

# Start a fresh dev server
nohup npm run dev -- --port 4321 --bypass-lock > /tmp/dev4321.log 2>&1 &
DEV_PID=$!
echo "dev server pid=$DEV_PID"

# Wait for the server to be ready
for i in $(seq 1 40); do
	if curl -s -o /dev/null --max-time 2 http://127.0.0.1:4321/login; then
		echo "dev server ready"
		break
	fi
	sleep 2
done

# Run Playwright against the running server
npx playwright test
RC=$?

echo "playwright exit=$RC"
# Keep the dev server running for manual browser testing
echo "dev server still running on :4321 (pid $DEV_PID)"
exit "$RC"
