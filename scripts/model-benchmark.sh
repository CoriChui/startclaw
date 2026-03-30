#!/bin/bash
# Model Benchmark — runs 10 queries via zeroclaw-chat.js, measures speed & quality
# Usage: ./scripts/model-benchmark.sh [port]

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CHAT="$SCRIPT_DIR/zeroclaw-chat.js"

PORT=${1:-$(docker ps --filter 'name=bot_' --format '{{.Ports}}' | head -1 | sed 's/.*:\([0-9]*\)->.*/\1/')}
MODEL=$(docker exec bot_ee73da26-4945-4b62-9b64-307750579541 grep 'default_model' /zeroclaw-data/.zeroclaw/config.toml 2>/dev/null | head -1 | cut -d'"' -f2)

echo ""
echo "🧪 Model Benchmark: $MODEL (port $PORT)"
echo "================================================"
echo ""

PASSED=0
FAILED=0
TOTAL_MS=0
RESULTS=""

run_test() {
  local name="$1"
  local msg="$2"
  local check="$3"

  printf "  %-15s " "$name"

  START_MS=$(($(date +%s%N)/1000000))
  RESP=$(timeout 180 node "$CHAT" "$msg" "$PORT" 2>/dev/null)
  EXIT=$?
  END_MS=$(($(date +%s%N)/1000000))
  ELAPSED=$(( END_MS - START_MS ))
  TOTAL_MS=$(( TOTAL_MS + ELAPSED ))

  # Extract full response after ---DONE---
  FULL=$(echo "$RESP" | sed -n '/^---DONE---$/,$ p' | tail -n +2)
  CHARS=${#FULL}

  if [ $EXIT -ne 0 ] || [ $ELAPSED -gt 179000 ]; then
    echo "❌ TIMEOUT (${ELAPSED}ms)"
    FAILED=$((FAILED+1))
    RESULTS="$RESULTS\n$name|FAIL|${ELAPSED}|0"
    return
  fi

  # Check response
  if echo "$FULL" | grep -qiE "$check"; then
    echo "✅ $(( ELAPSED / 1000 )).$(( (ELAPSED % 1000) / 100 ))s (${CHARS} chars)"
    PASSED=$((PASSED+1))
    RESULTS="$RESULTS\n$name|PASS|${ELAPSED}|${CHARS}"
  else
    echo "❌ $(( ELAPSED / 1000 )).$(( (ELAPSED % 1000) / 100 ))s — check failed (${CHARS} chars)"
    FAILED=$((FAILED+1))
    RESULTS="$RESULTS\n$name|FAIL|${ELAPSED}|${CHARS}"
  fi
}

# Reset session
node "$CHAT" "/new" "$PORT" >/dev/null 2>&1
sleep 2

# 10 tests
run_test "greeting"    "Hey"                                                        "hey|hello|hi|привет|help"
run_test "math"        "What is 847 * 23?"                                          "19.?481"
run_test "bitcoin"     "What's the current Bitcoin price?"                           "[0-9].*\\\$|\\\$.*[0-9]|BTC.*[0-9]"
run_test "salary"      "Senior Backend Engineer salary in Berlin"                    "€.*[0-9]|[0-9].*€|EUR|salary.*[0-9]"
run_test "translate"   "Translate 'hello world' to Russian, Japanese, Arabic"        "Привет|こんにち|مرحبا|привет"
run_test "code"        "Write a Python function to check if a number is prime"      "def.*prime\|is_prime\|prime"
run_test "wikipedia"   "Summarize the Wikipedia article about Kazakhstan"            "Kazakhstan|Astana|kazakh"
run_test "weather"     "What's the weather in Tokyo right now?"                      "Tokyo|tokyo|°|temperature|weather|rain|sun|cloud"
run_test "memory"      "My name is BenchmarkUser and I love coffee. Remember this."  "remember|stored|noted|got it|coffee|BenchmarkUser"
run_test "recall"      "What's my name and what do I love?"                          "BenchmarkUser|benchmark|coffee"

# Summary
echo ""
echo "================================================"
echo "  Model: $MODEL"
echo "  Passed: $PASSED/$(( PASSED + FAILED ))"
echo "  Avg time: $(( TOTAL_MS / 10 / 1000 )).$(( (TOTAL_MS / 10 % 1000) / 100 ))s"
echo "  Total time: $(( TOTAL_MS / 1000 ))s"
echo "================================================"
echo ""

# Save results
OUTFILE="$SCRIPT_DIR/../.planning/benchmark-$(echo $MODEL | tr '/' '-').txt"
echo "Model: $MODEL" > "$OUTFILE"
echo "Date: $(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$OUTFILE"
echo "Passed: $PASSED/$(( PASSED + FAILED ))" >> "$OUTFILE"
echo "Avg: $(( TOTAL_MS / 10 ))ms" >> "$OUTFILE"
echo "Total: ${TOTAL_MS}ms" >> "$OUTFILE"
echo "" >> "$OUTFILE"
echo -e "test|result|ms|chars$RESULTS" >> "$OUTFILE"
echo "Results saved to $OUTFILE"
