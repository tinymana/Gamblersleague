/**
 * Writes the Mac recording script for the voice line bank (shared/src/voiceLines.ts):
 *   npx tsx tools/voices/make-recorder.ts > tools/voices/record-gamblers-voices.command
 * The script asks for the ElevenLabs key in Terminal (it never leaves the Mac), casts the fifteen voices
 * into slots from their gender and age labels, shows the casting and the credit cost, then records every
 * line it doesn't already have and zips them. Re-running it resumes where it stopped.
 */
import { VOICE_SLOTS, voiceLines } from '../../shared/src/voiceLines.ts';

const IDS = ['IKne3meq5aSn9XLyUdCD', 'FGY2WhTYpPnrIDTdsKH5', 'EXAVITQu4vr4xnSDxMaL', 'CwhRBWXzGAHq8TQ4Fs17', 'hpp4J3VqNfWAUOO0d1Us', 'VcxG3gS9LOeusVhjV6fs', 'ynTHHllfDmGsZ3G8QJt9', '4Ihiyat2AFvCRGQ2Hycm', 'OF8aycveTXJGiYWzf5IN', 'HUhzc6T3O7ac6SwrrqL2', '2gPFXx8pN3Avh27Dw5Ma', 'sssn4wp3AspuK2kvy3Ym', 'HBDoL4wkcalemIO0nUAu', 'Df0A8fHl2LOO7kDNIlpg', 'esy0r39YPLQjOczyOib8'];
// What each slot wants: gender and age (0 young, 1 middle-aged, 2 older). The announcer is a mature voice.
const WANT: Record<string, [string, number]> = {
  announcer: ['male', 1],
  'dealer-man-young': ['male', 0], 'dealer-man-mid': ['male', 1], 'dealer-man-older': ['male', 2],
  'dealer-woman-young': ['female', 0], 'dealer-woman-mid': ['female', 1], 'dealer-woman-older': ['female', 2],
  'red-man-young': ['male', 0], 'red-man-older': ['male', 2], 'red-woman-young': ['female', 0], 'red-woman-older': ['female', 2],
  'blue-man-young': ['male', 0], 'blue-man-older': ['male', 2], 'blue-woman-young': ['female', 0], 'blue-woman-older': ['female', 2],
};
const lines = voiceLines();
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const total = lines.reduce((a, l) => a + l.text.length, 0);

const script = String.raw`#!/bin/zsh
# The Gambler's League — voice recorder (${lines.length} lines, about ${total.toLocaleString('en-US')} credits on Multilingual v2).
# Run it from Terminal:   zsh ~/Downloads/record-gamblers-voices.command
# Your ElevenLabs key stays on this Mac. Run it again any time: it skips lines it already has.
set -u
OUT="$HOME/Downloads/gamblers-voices"
MODEL="eleven_multilingual_v2"
API="${'$'}{GL_API:-https://api.elevenlabs.io/v1}"
mkdir -p "$OUT"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
IDS=(${IDS.join(' ')})
SLOTS=(${VOICE_SLOTS.join(' ')})
WANT_G=(${VOICE_SLOTS.map((s) => WANT[s][0]).join(' ')})
WANT_A=(${VOICE_SLOTS.map((s) => WANT[s][1]).join(' ')})

print ""
print "The Gambler's League — voice recorder"
print "${lines.length} lines in 15 voices. Files go to: $OUT"
print ""
print -n "Paste your ElevenLabs API key and press Enter (nothing shows while you paste): "
read -rs KEY
print ""
KEY="${'$'}{KEY//[[:space:]]/}"
[[ -z "$KEY" ]] && { print "No key entered. Run it again when you have it."; exit 1; }
print "Key received (${'$'}{#KEY} characters)."

# ---- casting: who plays which part ----------------------------------------------------------
if [[ -f "$OUT/casting.txt" ]]; then
  print "Using the casting from last time ($OUT/casting.txt)."
  typeset -A CAST
  while IFS=$'\t' read -r slot vid name; do CAST[$slot]=$vid; done < "$OUT/casting.txt"
else
  print "Looking up your 15 voices…"
  typeset -a NAME G A USED
  for i in {1..15}; do
    code=$(curl -sS -o "$TMP/v$i.json" -w "%{http_code}" -H "xi-api-key: $KEY" "$API/voices/$IDS[$i]")
    if [[ "$code" == "401" ]]; then
      if grep -q "permission" "$TMP/v$i.json" 2>/dev/null; then
        # The key works but isn't allowed to read voice details: cast without labels and carry on.
        (( i == 1 )) && print "  This key isn't allowed to read voice details (ElevenLabs: $(head -c 200 "$TMP/v$i.json")). Casting by order instead."
        NAME[$i]="$IDS[$i]"; G[$i]=""; A[$i]=1; USED[$i]=0
        continue
      fi
      print "ElevenLabs didn't accept that key: $(head -c 300 "$TMP/v$i.json")"
      print "Copy the whole key again from ElevenLabs (profile → API Keys) and run the script again."
      exit 1
    fi
    if [[ "$code" != "200" ]]; then
      # Not in this account's voices (e.g. it was added on another account). Still cast it, without its labels;
      # if ElevenLabs won't record with it, those lines are skipped and you'll be told which voice to add.
      print "  Couldn't look up $IDS[$i] on this account (ElevenLabs said $code); casting it without its labels."
      NAME[$i]="$IDS[$i]"; G[$i]=""; A[$i]=1; USED[$i]=0
      continue
    fi
    NAME[$i]=$(plutil -extract name raw -o - "$TMP/v$i.json" 2>/dev/null || print "Voice $i")
    g=$(plutil -extract labels.gender raw -o - "$TMP/v$i.json" 2>/dev/null || print "")
    a=$(plutil -extract labels.age raw -o - "$TMP/v$i.json" 2>/dev/null || print "")
    G[$i]=$g
    case "$a" in young*) A[$i]=0;; old*) A[$i]=2;; *) A[$i]=1;; esac
    USED[$i]=0
  done
  # Each part takes the best unused voice: right gender first, then the closest age.
  : > "$OUT/casting.txt"
  for s in {1..15}; do
    best=0; bestScore=-99
    for v in {1..15}; do
      (( USED[v] )) && continue
      score=0
      [[ "$G[$v]" == "$WANT_G[$s]" ]] && score=10
      d=$(( A[v] - WANT_A[s] )); (( d < 0 )) && d=$(( -d ))
      score=$(( score + 3 - d ))
      (( score > bestScore )) && { best=$v; bestScore=$score; }
    done
    USED[$best]=1
    print -r -- "$SLOTS[$s]	$IDS[$best]	$NAME[$best] ($G[$best], age $A[$best])" >> "$OUT/casting.txt"
  done
  typeset -A CAST
  while IFS=$'\t' read -r slot vid name; do CAST[$slot]=$vid; done < "$OUT/casting.txt"
fi
print ""
print "Casting:"
while IFS=$'\t' read -r slot vid name; do printf "  %-20s %s\n" "$slot" "$name"; done < "$OUT/casting.txt"

# ---- the lines -----------------------------------------------------------------------------
GL_DATA=$(cat <<'GL_LINES'
${lines.map((l) => `${l.slot}\t${l.id}\t${l.text.length}\t${b64(JSON.stringify(l.text))}`).join('\n')}
GL_LINES
)
need=0; todo=0
while IFS=$'\t' read -r slot id len enc; do
  [[ -s "$OUT/$slot/$id.mp3" ]] && continue
  need=$(( need + len )); todo=$(( todo + 1 ))
done <<< "$GL_DATA"
left=""
if curl -sS -o "$TMP/sub.json" -H "xi-api-key: $KEY" "$API/user/subscription"; then
  used=$(plutil -extract character_count raw -o - "$TMP/sub.json" 2>/dev/null || print "")
  limit=$(plutil -extract character_limit raw -o - "$TMP/sub.json" 2>/dev/null || print "")
  [[ -n "$used" && -n "$limit" ]] && left=$(( limit - used ))
fi
print ""
if (( todo == 0 )); then
  print "Every line is already recorded."
else
  if [[ -n "$left" ]]; then print "$todo lines to record, about $need credits (you have $left left)."; else print "$todo lines to record, about $need credits."; fi
  print -n "Press Enter to start, or type n and Enter to stop (send me the casting if it looks wrong): "
  read -r go
  [[ "$go" == n* || "$go" == N* ]] && exit 0
fi

# ---- record --------------------------------------------------------------------------------
done_n=0; fails=0
typeset -A SKIP
while IFS=$'\t' read -r slot id len enc; do
  f="$OUT/$slot/$id.mp3"
  [[ -s "$f" ]] && continue
  [[ -n "${'$'}{SKIP[$slot]:-}" ]] && continue
  mkdir -p "$OUT/$slot"
  text=$(print -r -- "$enc" | base64 -D)
  body="{\"model_id\":\"$MODEL\",\"text\":$text,\"voice_settings\":{\"stability\":0.45,\"similarity_boost\":0.8,\"style\":0.35,\"use_speaker_boost\":true}}"
  for attempt in 1 2 3; do
    code=$(curl -sS -o "$TMP/clip.mp3" -w "%{http_code}" -X POST "$API/text-to-speech/$CAST[$slot]?output_format=mp3_44100_128" \
      -H "xi-api-key: $KEY" -H "Content-Type: application/json" --data-binary "$body")
    [[ "$code" == "429" ]] && { sleep 3; continue; }
    break
  done
  if [[ "$code" == "200" ]]; then
    mv "$TMP/clip.mp3" "$f"; done_n=$(( done_n + 1 )); fails=0
    printf "\r  recorded %d of %d   " "$done_n" "$todo"
  else
    print ""
    if [[ "$code" == "404" ]] || grep -q "voice_not_found" "$TMP/clip.mp3" 2>/dev/null; then
      SKIP[$slot]=1
      print "Voice $CAST[$slot] ($slot) isn't available on this account. Skipping its lines for now."
      print "  To record them: open that voice in the ElevenLabs Voice Library on this account, click 'Add to my voices', and run this again."
      continue
    fi
    print "ElevenLabs said $code for $slot/$id: $(head -c 300 "$TMP/clip.mp3")"
    if [[ "$code" == "401" ]]; then
      print "This key can't record speech. In ElevenLabs, edit the key's permissions to allow Text to Speech (or make a new key with no restrictions), then run this again."
      exit 1
    fi
    if grep -q "quota" "$TMP/clip.mp3" 2>/dev/null; then print "Out of credits. What's recorded is kept; run this again once you have more."; break; fi
    fails=$(( fails + 1 )); (( fails >= 5 )) && { print "Five failures in a row, stopping. Run it again to retry."; break; }
  fi
done <<< "$GL_DATA"
print ""

# ---- package -------------------------------------------------------------------------------
cd "$HOME/Downloads" && rm -f gamblers-voices.zip && zip -qr gamblers-voices.zip gamblers-voices -x "*.DS_Store"
print "Done. Send me ~/Downloads/gamblers-voices.zip and I'll put the voices in the game."
open -R "$HOME/Downloads/gamblers-voices.zip" 2>/dev/null
`;
process.stdout.write(script);
