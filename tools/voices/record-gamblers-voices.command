#!/bin/zsh
# The Gambler's League — voice recorder (626 lines, about 13,371 credits on Multilingual v2).
# Run it from Terminal:   zsh ~/Downloads/record-gamblers-voices.command
# Your ElevenLabs key stays on this Mac. Run it again any time: it skips lines it already has.
set -u
OUT="$HOME/Downloads/gamblers-voices"
MODEL="eleven_multilingual_v2"
API="${GL_API:-https://api.elevenlabs.io/v1}"
mkdir -p "$OUT"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
IDS=(IKne3meq5aSn9XLyUdCD FGY2WhTYpPnrIDTdsKH5 EXAVITQu4vr4xnSDxMaL CwhRBWXzGAHq8TQ4Fs17 hpp4J3VqNfWAUOO0d1Us VcxG3gS9LOeusVhjV6fs ynTHHllfDmGsZ3G8QJt9 4Ihiyat2AFvCRGQ2Hycm OF8aycveTXJGiYWzf5IN HUhzc6T3O7ac6SwrrqL2 2gPFXx8pN3Avh27Dw5Ma sssn4wp3AspuK2kvy3Ym HBDoL4wkcalemIO0nUAu Df0A8fHl2LOO7kDNIlpg esy0r39YPLQjOczyOib8)
SLOTS=(announcer dealer-man-young dealer-man-mid dealer-man-older dealer-woman-young dealer-woman-mid dealer-woman-older red-man-young red-man-older red-woman-young red-woman-older blue-man-young blue-man-older blue-woman-young blue-woman-older)
WANT_G=(male male male male female female female male male female female male male female female)
WANT_A=(1 0 1 2 0 1 2 0 2 0 2 0 2 0 2)

print ""
print "The Gambler's League — voice recorder"
print "626 lines in 15 voices. Files go to: $OUT"
print ""
print -n "Paste your ElevenLabs API key and press Enter (nothing shows while you paste): "
read -rs KEY
print ""
KEY="${KEY//[[:space:]]/}"
[[ -z "$KEY" ]] && { print "No key entered. Run it again when you have it."; exit 1; }
print "Key received (${#KEY} characters)."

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
announcer	welcome	63	IldlbGNvbWUgdG8gdGhlIEdhbWJsZXLigJlzIExlYWd1ZS4gVG9uaWdodCwgaXTigJlzIFJlZCB2ZXJzdXMgQmx1ZS4i
announcer	jackpot-1	49	IkphY2twb3QhIFRoZSBMZWFndWUgSmFja3BvdCBqdXN0IGhpdCBvbiBTbG90IFJvdyEi
announcer	jackpot-2	50	IlNvbWVib2R5IGp1c3QgYnJva2UgdGhlIGJhbmsgb24gU2xvdCBSb3cuIEphY2twb3QhIg==
announcer	billion-red	53	IlRlYW0gUmVkIGlzIHdvcnRoIGEgYmlsbGlvbiEgVGVhbSBSZWQgd2lucyB0aGUgbW9udGghIg==
announcer	billion-blue	55	IlRlYW0gQmx1ZSBpcyB3b3J0aCBhIGJpbGxpb24hIFRlYW0gQmx1ZSB3aW5zIHRoZSBtb250aCEi
announcer	month-red	36	IlRoYXTigJlzIHRoZSBtb250aC4gVGVhbSBSZWQgdGFrZXMgaXQhIg==
announcer	month-blue	37	IlRoYXTigJlzIHRoZSBtb250aC4gVGVhbSBCbHVlIHRha2VzIGl0ISI=
announcer	month-tie	24	IkRlYWQgZXZlbi4gV2hhdCBhIG1vbnRoLiI=
announcer	lead-red	24	IlRlYW0gUmVkIHRha2VzIHRoZSBsZWFkISI=
announcer	lead-blue	25	IlRlYW0gQmx1ZSB0YWtlcyB0aGUgbGVhZCEi
announcer	final-hour	42	Ik9uZSBob3VyIGxlZnQgaW4gdGhlIG1vbnRoLiBNYWtlIGl0IGNvdW50LiI=
announcer	final-ten	30	IlRlbiBtaW51dGVzIGxlZnQgaW4gdGhlIG1vbnRoISI=
announcer	new-month	61	IkEgbmV3IG1vbnRoIHN0YXJ0cyBub3cuIEV2ZXJ5Ym9keeKAmXMgYmFjayB0byBhIHRob3VzYW5kIGNoaXBzLiI=
announcer	draft	27	IkRyYWZ0IGRheSEgUGljayB5b3VyIGVpZ2h0LiI=
announcer	big-win-1	24	IkJpZyB3aW5uZXIgb24gdGhlIGZsb29yISI=
announcer	big-win-2	45	Ik5vdyB0aGF04oCZcyBob3cgeW91IHBsYXkgdGhlIEdhbWJsZXLigJlzIExlYWd1ZSEi
announcer	billionaire	57	IkxhZGllcyBhbmQgZ2VudGxlbWVuLCB3ZSBoYXZlIGEgYmlsbGlvbmFpcmUgb24gdGhlIGZsb29yISI=
announcer	rank-up	36	IkNvbmdyYXR1bGF0aW9ucy4gWW91IGp1c3QgcmFua2VkIHVwLiI=
announcer	high-limit	35	IlRoZSBIaWdoIExpbWl0IFJhaWwgaXMgb3BlbiB0byB5b3UuIg==
announcer	pit-100	28	IldlbGNvbWUgdG8gdGhlIFJhbmsgMTAwIFBpdC4i
announcer	loan	58	IlRoZSBob3VzZSBmcm9udHMgeW91IGEgdGhvdXNhbmQuIERvbuKAmXQgZm9yZ2V0IHdobyB5b3Ugb3dlLiI=
announcer	debt	46	IlVucGFpZCBsb2FucyBqdXN0IGNhbWUgb2ZmIHlvdXIgdGVhbeKAmXMgbGVnYWN5LiI=
dealer-man-young	bets-open	16	IlBsYWNlIHlvdXIgYmV0cy4i
dealer-man-young	bets-please	13	IkJldHMsIHBsZWFzZS4i
dealer-man-young	last-call	19	Ikxhc3QgY2FsbCBmb3IgYmV0cy4i
dealer-man-young	no-more-bets	13	Ik5vIG1vcmUgYmV0cy4i
dealer-man-young	good-luck	20	Ikdvb2QgbHVjaywgZXZlcnlvbmUuIg==
dealer-man-young	winner	7	Ildpbm5lciEi
dealer-man-young	nice-hand	10	Ik5pY2UgaGFuZC4i
dealer-man-young	push	14	IlRoYXTigJlzIGEgcHVzaC4i
dealer-man-young	next-time	22	IkJldHRlciBsdWNrIG5leHQgdGltZS4i
dealer-man-young	welcome	20	IldlbGNvbWUgdG8gbXkgdGFibGUuIg==
dealer-man-young	shuffle	13	IlNodWZmbGluZyB1cC4i
dealer-man-young	here-we-go	11	IkhlcmUgd2UgZ28uIg==
dealer-man-young	congrats	16	IkNvbmdyYXR1bGF0aW9ucyEi
dealer-man-young	big-winner	21	IldlIGhhdmUgYSBiaWcgd2lubmVyISI=
dealer-man-young	thanks	19	IlRoYW5rcyBmb3IgcGxheWluZy4i
dealer-man-young	house-wins	25	IlRoZSBob3VzZSB0YWtlcyB0aGlzIG9uZS4i
dealer-man-young	qualifies	17	IkRlYWxlciBxdWFsaWZpZXMuIg==
dealer-man-young	no-qualify	23	IkRlYWxlciBkb2VzbuKAmXQgcXVhbGlmeS4i
dealer-man-young	raise-or-fold	14	IlJhaXNlIG9yIGZvbGQ/Ig==
dealer-man-young	play-or-fold	13	IlBsYXkgb3IgZm9sZD8i
dealer-man-young	pair-plus	15	IlBhaXIgUGx1cyBwYXlzISI=
dealer-man-young	round-she-goes	25	IlJvdW5kIGFuZCByb3VuZCBzaGUgZ29lcyEi
dealer-man-young	wheel-one	11	Ik9uZSBkb2xsYXIhIg==
dealer-man-young	wheel-two	12	IlR3byBkb2xsYXJzISI=
dealer-man-young	wheel-five	13	IkZpdmUgZG9sbGFycyEi
dealer-man-young	wheel-ten	12	IlRlbiBkb2xsYXJzISI=
dealer-man-young	wheel-twenty	15	IlR3ZW50eSBkb2xsYXJzISI=
dealer-man-young	wheel-special	35	IlRoZSBHTCBzcGVjaWFsISBUd2VudHktZm91ciB0byBvbmUhIg==
dealer-man-young	blinds	14	IkJsaW5kcyBhcmUgaW4uIg==
dealer-man-young	flop	9	IlRoZSBmbG9wLiI=
dealer-man-young	turn	9	IlRoZSB0dXJuLiI=
dealer-man-young	river	10	IlRoZSByaXZlci4i
dealer-man-young	showdown	9	IlNob3dkb3duLiI=
dealer-man-young	all-in	7	IkFsbCBpbiEi
dealer-man-young	ship-it	8	IlNoaXAgaXQhIg==
dealer-man-young	third-street	13	IlRoaXJkIHN0cmVldC4i
dealer-man-young	last-card	21	Ikxhc3QgY2FyZCwgZmFjZSBkb3duLiI=
dealer-man-young	queen-up	23	IkEgcXVlZW4hIE5ldyB3aWxkIGNhcmQuIg==
dealer-man-young	wild-threes	26	IlRocmVlcyBhbmQgbmluZXMgYXJlIHdpbGQuIg==
dealer-man-mid	bets-open	16	IlBsYWNlIHlvdXIgYmV0cy4i
dealer-man-mid	bets-please	13	IkJldHMsIHBsZWFzZS4i
dealer-man-mid	last-call	19	Ikxhc3QgY2FsbCBmb3IgYmV0cy4i
dealer-man-mid	no-more-bets	13	Ik5vIG1vcmUgYmV0cy4i
dealer-man-mid	good-luck	20	Ikdvb2QgbHVjaywgZXZlcnlvbmUuIg==
dealer-man-mid	winner	7	Ildpbm5lciEi
dealer-man-mid	nice-hand	10	Ik5pY2UgaGFuZC4i
dealer-man-mid	push	14	IlRoYXTigJlzIGEgcHVzaC4i
dealer-man-mid	next-time	22	IkJldHRlciBsdWNrIG5leHQgdGltZS4i
dealer-man-mid	welcome	20	IldlbGNvbWUgdG8gbXkgdGFibGUuIg==
dealer-man-mid	shuffle	13	IlNodWZmbGluZyB1cC4i
dealer-man-mid	here-we-go	11	IkhlcmUgd2UgZ28uIg==
dealer-man-mid	congrats	16	IkNvbmdyYXR1bGF0aW9ucyEi
dealer-man-mid	big-winner	21	IldlIGhhdmUgYSBiaWcgd2lubmVyISI=
dealer-man-mid	thanks	19	IlRoYW5rcyBmb3IgcGxheWluZy4i
dealer-man-mid	house-wins	25	IlRoZSBob3VzZSB0YWtlcyB0aGlzIG9uZS4i
dealer-man-mid	blackjack	10	IkJsYWNramFjayEi
dealer-man-mid	dealer-busts	13	IkRlYWxlciBidXN0cyEi
dealer-man-mid	dealer-bj	21	IkRlYWxlciBoYXMgYmxhY2tqYWNrLiI=
dealer-man-mid	double	14	IkRvdWJsaW5nIGRvd24uIg==
dealer-man-mid	split	10	IlNwbGl0dGluZy4i
dealer-man-mid	dealer-17	21	IkRlYWxlciBoYXMgc2V2ZW50ZWVuLiI=
dealer-man-mid	dealer-18	20	IkRlYWxlciBoYXMgZWlnaHRlZW4uIg==
dealer-man-mid	dealer-19	20	IkRlYWxlciBoYXMgbmluZXRlZW4uIg==
dealer-man-mid	dealer-20	18	IkRlYWxlciBoYXMgdHdlbnR5LiI=
dealer-man-mid	dealer-21	22	IkRlYWxlciBoYXMgdHdlbnR5LW9uZS4i
dealer-man-mid	ball-rolling	20	IlRoZSBiYWxsIGlzIHJvbGxpbmcuIg==
dealer-man-mid	rl-0	12	Ilplcm8sIGdyZWVuISI=
dealer-man-mid	rl-1	9	Ik9uZSwgcmVkLiI=
dealer-man-mid	rl-2	11	IlR3bywgYmxhY2suIg==
dealer-man-mid	rl-3	11	IlRocmVlLCByZWQuIg==
dealer-man-mid	rl-4	12	IkZvdXIsIGJsYWNrLiI=
dealer-man-mid	rl-5	10	IkZpdmUsIHJlZC4i
dealer-man-mid	rl-6	11	IlNpeCwgYmxhY2suIg==
dealer-man-mid	rl-7	11	IlNldmVuLCByZWQuIg==
dealer-man-mid	rl-8	13	IkVpZ2h0LCBibGFjay4i
dealer-man-mid	rl-9	10	Ik5pbmUsIHJlZC4i
dealer-man-mid	rl-10	11	IlRlbiwgYmxhY2suIg==
dealer-man-mid	rl-11	14	IkVsZXZlbiwgYmxhY2suIg==
dealer-man-mid	rl-12	12	IlR3ZWx2ZSwgcmVkLiI=
dealer-man-mid	rl-13	16	IlRoaXJ0ZWVuLCBibGFjay4i
dealer-man-mid	rl-14	14	IkZvdXJ0ZWVuLCByZWQuIg==
dealer-man-mid	rl-15	15	IkZpZnRlZW4sIGJsYWNrLiI=
dealer-man-mid	rl-16	13	IlNpeHRlZW4sIHJlZC4i
dealer-man-mid	rl-17	17	IlNldmVudGVlbiwgYmxhY2suIg==
dealer-man-mid	rl-18	14	IkVpZ2h0ZWVuLCByZWQuIg==
dealer-man-mid	rl-19	14	Ik5pbmV0ZWVuLCByZWQuIg==
dealer-man-mid	rl-20	14	IlR3ZW50eSwgYmxhY2suIg==
dealer-man-mid	rl-21	16	IlR3ZW50eS1vbmUsIHJlZC4i
dealer-man-mid	rl-22	18	IlR3ZW50eS10d28sIGJsYWNrLiI=
dealer-man-mid	rl-23	18	IlR3ZW50eS10aHJlZSwgcmVkLiI=
dealer-man-mid	rl-24	19	IlR3ZW50eS1mb3VyLCBibGFjay4i
dealer-man-mid	rl-25	17	IlR3ZW50eS1maXZlLCByZWQuIg==
dealer-man-mid	rl-26	18	IlR3ZW50eS1zaXgsIGJsYWNrLiI=
dealer-man-mid	rl-27	18	IlR3ZW50eS1zZXZlbiwgcmVkLiI=
dealer-man-mid	rl-28	20	IlR3ZW50eS1laWdodCwgYmxhY2suIg==
dealer-man-mid	rl-29	19	IlR3ZW50eS1uaW5lLCBibGFjay4i
dealer-man-mid	rl-30	12	IlRoaXJ0eSwgcmVkLiI=
dealer-man-mid	rl-31	18	IlRoaXJ0eS1vbmUsIGJsYWNrLiI=
dealer-man-mid	rl-32	16	IlRoaXJ0eS10d28sIHJlZC4i
dealer-man-mid	rl-33	20	IlRoaXJ0eS10aHJlZSwgYmxhY2suIg==
dealer-man-mid	rl-34	17	IlRoaXJ0eS1mb3VyLCByZWQuIg==
dealer-man-mid	rl-35	19	IlRoaXJ0eS1maXZlLCBibGFjay4i
dealer-man-mid	rl-36	16	IlRoaXJ0eS1zaXgsIHJlZC4i
dealer-man-older	bets-open	16	IlBsYWNlIHlvdXIgYmV0cy4i
dealer-man-older	bets-please	13	IkJldHMsIHBsZWFzZS4i
dealer-man-older	last-call	19	Ikxhc3QgY2FsbCBmb3IgYmV0cy4i
dealer-man-older	no-more-bets	13	Ik5vIG1vcmUgYmV0cy4i
dealer-man-older	good-luck	20	Ikdvb2QgbHVjaywgZXZlcnlvbmUuIg==
dealer-man-older	winner	7	Ildpbm5lciEi
dealer-man-older	nice-hand	10	Ik5pY2UgaGFuZC4i
dealer-man-older	push	14	IlRoYXTigJlzIGEgcHVzaC4i
dealer-man-older	next-time	22	IkJldHRlciBsdWNrIG5leHQgdGltZS4i
dealer-man-older	welcome	20	IldlbGNvbWUgdG8gbXkgdGFibGUuIg==
dealer-man-older	shuffle	13	IlNodWZmbGluZyB1cC4i
dealer-man-older	here-we-go	11	IkhlcmUgd2UgZ28uIg==
dealer-man-older	congrats	16	IkNvbmdyYXR1bGF0aW9ucyEi
dealer-man-older	big-winner	21	IldlIGhhdmUgYSBiaWcgd2lubmVyISI=
dealer-man-older	thanks	19	IlRoYW5rcyBmb3IgcGxheWluZy4i
dealer-man-older	house-wins	25	IlRoZSBob3VzZSB0YWtlcyB0aGlzIG9uZS4i
dealer-man-older	player-wins	12	IlBsYXllciB3aW5zLiI=
dealer-man-older	banker-wins	12	IkJhbmtlciB3aW5zLiI=
dealer-man-older	tie	11	Ikl04oCZcyBhIHRpZS4i
dealer-man-older	natural-8	16	IkEgbmF0dXJhbCBlaWdodCEi
dealer-man-older	natural-9	15	IkEgbmF0dXJhbCBuaW5lISI=
dealer-man-older	player-draws	13	IlBsYXllciBkcmF3cy4i
dealer-man-older	banker-draws	13	IkJhbmtlciBkcmF3cy4i
dealer-man-older	coming-out	11	IkNvbWluZyBvdXQhIg==
dealer-man-older	new-shooter	23	Ik5ldyBzaG9vdGVyIGNvbWluZyBvdXQhIg==
dealer-man-older	winner-7	30	IlNldmVuLCB3aW5uZXIgb24gdGhlIGNvbWUtb3V0ISI=
dealer-man-older	yo	9	IllvLWxldmVuISI=
dealer-man-older	aces	16	IkFjZXMhIENyYXBzIHR3by4i
dealer-man-older	ace-deuce	23	IkFjZS1kZXVjZSwgY3JhcHMgdGhyZWUuIg==
dealer-man-older	midnight	23	Ik1pZG5pZ2h0ISBDcmFwcyB0d2VsdmUuIg==
dealer-man-older	seven-out	21	IlNldmVuIG91dCEgTGluZSBhd2F5LiI=
dealer-man-older	point-made	26	Ildpbm5lciEgVGhlIHBvaW50IGlzIG1hZGUuIg==
dealer-man-older	point-4	27	IlRoZSBwb2ludCBpcyBmb3VyLiBNYXJrIGl0ISI=
dealer-man-older	point-5	27	IlRoZSBwb2ludCBpcyBmaXZlLiBNYXJrIGl0ISI=
dealer-man-older	point-6	26	IlRoZSBwb2ludCBpcyBzaXguIE1hcmsgaXQhIg==
dealer-man-older	point-8	28	IlRoZSBwb2ludCBpcyBlaWdodC4gTWFyayBpdCEi
dealer-man-older	point-9	27	IlRoZSBwb2ludCBpcyBuaW5lLiBNYXJrIGl0ISI=
dealer-man-older	point-10	26	IlRoZSBwb2ludCBpcyB0ZW4uIE1hcmsgaXQhIg==
dealer-man-older	hard-4	19	IkZvdXIsIHRoZSBoYXJkIHdheSEi
dealer-man-older	hard-6	18	IlNpeCwgdGhlIGhhcmQgd2F5ISI=
dealer-man-older	hard-8	20	IkVpZ2h0LCB0aGUgaGFyZCB3YXkhIg==
dealer-man-older	hard-10	18	IlRlbiwgdGhlIGhhcmQgd2F5ISI=
dealer-man-older	roll-3	6	IlRocmVlLiI=
dealer-man-older	roll-4	5	IkZvdXIuIg==
dealer-man-older	roll-5	5	IkZpdmUuIg==
dealer-man-older	roll-6	4	IlNpeC4i
dealer-man-older	roll-8	6	IkVpZ2h0LiI=
dealer-man-older	roll-9	5	Ik5pbmUuIg==
dealer-man-older	roll-10	4	IlRlbi4i
dealer-man-older	roll-11	7	IkVsZXZlbi4i
dealer-man-older	blinds	14	IkJsaW5kcyBhcmUgaW4uIg==
dealer-man-older	flop	9	IlRoZSBmbG9wLiI=
dealer-man-older	turn	9	IlRoZSB0dXJuLiI=
dealer-man-older	river	10	IlRoZSByaXZlci4i
dealer-man-older	showdown	9	IlNob3dkb3duLiI=
dealer-man-older	all-in	7	IkFsbCBpbiEi
dealer-man-older	ship-it	8	IlNoaXAgaXQhIg==
dealer-man-older	third-street	13	IlRoaXJkIHN0cmVldC4i
dealer-man-older	last-card	21	Ikxhc3QgY2FyZCwgZmFjZSBkb3duLiI=
dealer-man-older	queen-up	23	IkEgcXVlZW4hIE5ldyB3aWxkIGNhcmQuIg==
dealer-man-older	wild-threes	26	IlRocmVlcyBhbmQgbmluZXMgYXJlIHdpbGQuIg==
dealer-woman-young	bets-open	16	IlBsYWNlIHlvdXIgYmV0cy4i
dealer-woman-young	bets-please	13	IkJldHMsIHBsZWFzZS4i
dealer-woman-young	last-call	19	Ikxhc3QgY2FsbCBmb3IgYmV0cy4i
dealer-woman-young	no-more-bets	13	Ik5vIG1vcmUgYmV0cy4i
dealer-woman-young	good-luck	20	Ikdvb2QgbHVjaywgZXZlcnlvbmUuIg==
dealer-woman-young	winner	7	Ildpbm5lciEi
dealer-woman-young	nice-hand	10	Ik5pY2UgaGFuZC4i
dealer-woman-young	push	14	IlRoYXTigJlzIGEgcHVzaC4i
dealer-woman-young	next-time	22	IkJldHRlciBsdWNrIG5leHQgdGltZS4i
dealer-woman-young	welcome	20	IldlbGNvbWUgdG8gbXkgdGFibGUuIg==
dealer-woman-young	shuffle	13	IlNodWZmbGluZyB1cC4i
dealer-woman-young	here-we-go	11	IkhlcmUgd2UgZ28uIg==
dealer-woman-young	congrats	16	IkNvbmdyYXR1bGF0aW9ucyEi
dealer-woman-young	big-winner	21	IldlIGhhdmUgYSBiaWcgd2lubmVyISI=
dealer-woman-young	thanks	19	IlRoYW5rcyBmb3IgcGxheWluZy4i
dealer-woman-young	house-wins	25	IlRoZSBob3VzZSB0YWtlcyB0aGlzIG9uZS4i
dealer-woman-young	blackjack	10	IkJsYWNramFjayEi
dealer-woman-young	dealer-busts	13	IkRlYWxlciBidXN0cyEi
dealer-woman-young	dealer-bj	21	IkRlYWxlciBoYXMgYmxhY2tqYWNrLiI=
dealer-woman-young	double	14	IkRvdWJsaW5nIGRvd24uIg==
dealer-woman-young	split	10	IlNwbGl0dGluZy4i
dealer-woman-young	dealer-17	21	IkRlYWxlciBoYXMgc2V2ZW50ZWVuLiI=
dealer-woman-young	dealer-18	20	IkRlYWxlciBoYXMgZWlnaHRlZW4uIg==
dealer-woman-young	dealer-19	20	IkRlYWxlciBoYXMgbmluZXRlZW4uIg==
dealer-woman-young	dealer-20	18	IkRlYWxlciBoYXMgdHdlbnR5LiI=
dealer-woman-young	dealer-21	22	IkRlYWxlciBoYXMgdHdlbnR5LW9uZS4i
dealer-woman-young	shaking	17	IlNoYWtpbmcgdGhlIGRvbWUuIg==
dealer-woman-young	small	11	IlNtYWxsIHdpbnMhIg==
dealer-woman-young	big	9	IkJpZyB3aW5zISI=
dealer-woman-young	triple	29	IkEgdHJpcGxlISBTbWFsbCBhbmQgQmlnIGxvc2UuIg==
dealer-woman-young	total-4	11	IlRvdGFsIGZvdXIuIg==
dealer-woman-young	total-5	11	IlRvdGFsIGZpdmUuIg==
dealer-woman-young	total-6	10	IlRvdGFsIHNpeC4i
dealer-woman-young	total-7	12	IlRvdGFsIHNldmVuLiI=
dealer-woman-young	total-8	12	IlRvdGFsIGVpZ2h0LiI=
dealer-woman-young	total-9	11	IlRvdGFsIG5pbmUuIg==
dealer-woman-young	total-10	10	IlRvdGFsIHRlbi4i
dealer-woman-young	total-11	13	IlRvdGFsIGVsZXZlbi4i
dealer-woman-young	total-12	13	IlRvdGFsIHR3ZWx2ZS4i
dealer-woman-young	total-13	15	IlRvdGFsIHRoaXJ0ZWVuLiI=
dealer-woman-young	total-14	15	IlRvdGFsIGZvdXJ0ZWVuLiI=
dealer-woman-young	total-15	14	IlRvdGFsIGZpZnRlZW4uIg==
dealer-woman-young	total-16	14	IlRvdGFsIHNpeHRlZW4uIg==
dealer-woman-young	total-17	16	IlRvdGFsIHNldmVudGVlbi4i
dealer-woman-young	blinds	14	IkJsaW5kcyBhcmUgaW4uIg==
dealer-woman-young	flop	9	IlRoZSBmbG9wLiI=
dealer-woman-young	turn	9	IlRoZSB0dXJuLiI=
dealer-woman-young	river	10	IlRoZSByaXZlci4i
dealer-woman-young	showdown	9	IlNob3dkb3duLiI=
dealer-woman-young	all-in	7	IkFsbCBpbiEi
dealer-woman-young	ship-it	8	IlNoaXAgaXQhIg==
dealer-woman-young	third-street	13	IlRoaXJkIHN0cmVldC4i
dealer-woman-young	last-card	21	Ikxhc3QgY2FyZCwgZmFjZSBkb3duLiI=
dealer-woman-young	queen-up	23	IkEgcXVlZW4hIE5ldyB3aWxkIGNhcmQuIg==
dealer-woman-young	wild-threes	26	IlRocmVlcyBhbmQgbmluZXMgYXJlIHdpbGQuIg==
dealer-woman-young	war-tie	25	IkEgdGllISBXYXIsIG9yIHN1cnJlbmRlcj8i
dealer-woman-young	war-go	19	IldhciEgQnVybmluZyB0aHJlZS4i
dealer-woman-young	war-win	16	IllvdSB3aW4gdGhlIHdhciEi
dealer-woman-young	war-surrender	27	IlN1cnJlbmRlci4gSGFsZiBjb21lcyBiYWNrLiI=
dealer-woman-mid	bets-open	16	IlBsYWNlIHlvdXIgYmV0cy4i
dealer-woman-mid	bets-please	13	IkJldHMsIHBsZWFzZS4i
dealer-woman-mid	last-call	19	Ikxhc3QgY2FsbCBmb3IgYmV0cy4i
dealer-woman-mid	no-more-bets	13	Ik5vIG1vcmUgYmV0cy4i
dealer-woman-mid	good-luck	20	Ikdvb2QgbHVjaywgZXZlcnlvbmUuIg==
dealer-woman-mid	winner	7	Ildpbm5lciEi
dealer-woman-mid	nice-hand	10	Ik5pY2UgaGFuZC4i
dealer-woman-mid	push	14	IlRoYXTigJlzIGEgcHVzaC4i
dealer-woman-mid	next-time	22	IkJldHRlciBsdWNrIG5leHQgdGltZS4i
dealer-woman-mid	welcome	20	IldlbGNvbWUgdG8gbXkgdGFibGUuIg==
dealer-woman-mid	shuffle	13	IlNodWZmbGluZyB1cC4i
dealer-woman-mid	here-we-go	11	IkhlcmUgd2UgZ28uIg==
dealer-woman-mid	congrats	16	IkNvbmdyYXR1bGF0aW9ucyEi
dealer-woman-mid	big-winner	21	IldlIGhhdmUgYSBiaWcgd2lubmVyISI=
dealer-woman-mid	thanks	19	IlRoYW5rcyBmb3IgcGxheWluZy4i
dealer-woman-mid	house-wins	25	IlRoZSBob3VzZSB0YWtlcyB0aGlzIG9uZS4i
dealer-woman-mid	qualifies	17	IkRlYWxlciBxdWFsaWZpZXMuIg==
dealer-woman-mid	no-qualify	23	IkRlYWxlciBkb2VzbuKAmXQgcXVhbGlmeS4i
dealer-woman-mid	raise-or-fold	14	IlJhaXNlIG9yIGZvbGQ/Ig==
dealer-woman-mid	play-or-fold	13	IlBsYXkgb3IgZm9sZD8i
dealer-woman-mid	pair-plus	15	IlBhaXIgUGx1cyBwYXlzISI=
dealer-woman-mid	house-way	22	IlNldHRpbmcgdGhlIGhvdXNlIHdheS4i
dealer-woman-mid	both-win	19	IllvdSB3aW4gYm90aCBoYW5kcyEi
dealer-woman-mid	one-each	24	Ik9uZSBlYWNoLiBUaGF04oCZcyBhIHB1c2guIg==
dealer-woman-mid	pai-gow	23	IlBhaSBHb3cuIE5vdGhpbmcgaW4gaXQuIg==
dealer-woman-mid	rd-consecutive	27	IkNvbnNlY3V0aXZlLiBUaGF04oCZcyBhIHB1c2guIg==
dealer-woman-mid	rd-pair	34	IkEgcGFpciEgTGV04oCZcyBzZWUgaWYgd2UgaGl0IHRocmVlLiI=
dealer-woman-mid	rd-trips	31	IlRocmVlIG9mIGEga2luZCEgRWxldmVuIHRvIG9uZSEi
dealer-woman-mid	rd-raise	15	IlJhaXNlIG9yIHN0YW5kPyI=
dealer-woman-mid	rd-inside	15	Ikluc2lkZSEgV2lubmVyISI=
dealer-woman-mid	rd-outside	24	Ik91dHNpZGUuIEhvdXNlIHRha2VzIGl0LiI=
dealer-woman-mid	rd-spread-1	32	IlNwcmVhZCBvZiBvbmUuIFBheXMgZml2ZSB0byBvbmUuIg==
dealer-woman-mid	rd-spread-2	32	IlNwcmVhZCBvZiB0d28uIFBheXMgZm91ciB0byBvbmUuIg==
dealer-woman-mid	rd-spread-3	33	IlNwcmVhZCBvZiB0aHJlZS4gUGF5cyB0d28gdG8gb25lLiI=
dealer-woman-mid	rd-spread-4	27	IlNwcmVhZCBvZiBmb3VyLiBFdmVuIG1vbmV5LiI=
dealer-woman-mid	rd-spread-5	27	IlNwcmVhZCBvZiBmaXZlLiBFdmVuIG1vbmV5LiI=
dealer-woman-mid	rd-spread-6	26	IlNwcmVhZCBvZiBzaXguIEV2ZW4gbW9uZXkuIg==
dealer-woman-mid	rd-spread-7	28	IlNwcmVhZCBvZiBzZXZlbi4gRXZlbiBtb25leS4i
dealer-woman-mid	rd-spread-8	28	IlNwcmVhZCBvZiBlaWdodC4gRXZlbiBtb25leS4i
dealer-woman-mid	rd-spread-9	27	IlNwcmVhZCBvZiBuaW5lLiBFdmVuIG1vbmV5LiI=
dealer-woman-mid	rd-spread-10	26	IlNwcmVhZCBvZiB0ZW4uIEV2ZW4gbW9uZXkuIg==
dealer-woman-mid	rd-spread-11	29	IlNwcmVhZCBvZiBlbGV2ZW4uIEV2ZW4gbW9uZXkuIg==
dealer-woman-mid	blinds	14	IkJsaW5kcyBhcmUgaW4uIg==
dealer-woman-mid	flop	9	IlRoZSBmbG9wLiI=
dealer-woman-mid	turn	9	IlRoZSB0dXJuLiI=
dealer-woman-mid	river	10	IlRoZSByaXZlci4i
dealer-woman-mid	showdown	9	IlNob3dkb3duLiI=
dealer-woman-mid	all-in	7	IkFsbCBpbiEi
dealer-woman-mid	ship-it	8	IlNoaXAgaXQhIg==
dealer-woman-mid	third-street	13	IlRoaXJkIHN0cmVldC4i
dealer-woman-mid	last-card	21	Ikxhc3QgY2FyZCwgZmFjZSBkb3duLiI=
dealer-woman-mid	queen-up	23	IkEgcXVlZW4hIE5ldyB3aWxkIGNhcmQuIg==
dealer-woman-mid	wild-threes	26	IlRocmVlcyBhbmQgbmluZXMgYXJlIHdpbGQuIg==
dealer-woman-older	bets-open	16	IlBsYWNlIHlvdXIgYmV0cy4i
dealer-woman-older	bets-please	13	IkJldHMsIHBsZWFzZS4i
dealer-woman-older	last-call	19	Ikxhc3QgY2FsbCBmb3IgYmV0cy4i
dealer-woman-older	no-more-bets	13	Ik5vIG1vcmUgYmV0cy4i
dealer-woman-older	good-luck	20	Ikdvb2QgbHVjaywgZXZlcnlvbmUuIg==
dealer-woman-older	winner	7	Ildpbm5lciEi
dealer-woman-older	nice-hand	10	Ik5pY2UgaGFuZC4i
dealer-woman-older	push	14	IlRoYXTigJlzIGEgcHVzaC4i
dealer-woman-older	next-time	22	IkJldHRlciBsdWNrIG5leHQgdGltZS4i
dealer-woman-older	welcome	20	IldlbGNvbWUgdG8gbXkgdGFibGUuIg==
dealer-woman-older	shuffle	13	IlNodWZmbGluZyB1cC4i
dealer-woman-older	here-we-go	11	IkhlcmUgd2UgZ28uIg==
dealer-woman-older	congrats	16	IkNvbmdyYXR1bGF0aW9ucyEi
dealer-woman-older	big-winner	21	IldlIGhhdmUgYSBiaWcgd2lubmVyISI=
dealer-woman-older	thanks	19	IlRoYW5rcyBmb3IgcGxheWluZy4i
dealer-woman-older	house-wins	25	IlRoZSBob3VzZSB0YWtlcyB0aGlzIG9uZS4i
dealer-woman-older	bingo-start	22	IkV5ZXMgZG93biwgaGVyZSB3ZSBnbyEi
dealer-woman-older	bingo-done	38	IlRoYXTigJlzIHRoaXJ0eSBiYWxscy4gQ2hlY2sgeW91ciBjYXJkcy4i
dealer-woman-older	bingo-line	15	IldlIGhhdmUgYSBsaW5lISI=
dealer-woman-older	bingo-1	7	IkIsIG9uZS4i
dealer-woman-older	bingo-2	7	IkIsIHR3by4i
dealer-woman-older	bingo-3	9	IkIsIHRocmVlLiI=
dealer-woman-older	bingo-4	8	IkIsIGZvdXIuIg==
dealer-woman-older	bingo-5	8	IkIsIGZpdmUuIg==
dealer-woman-older	bingo-6	7	IkIsIHNpeC4i
dealer-woman-older	bingo-7	12	Ikx1Y2t5IHNldmVuISI=
dealer-woman-older	bingo-8	9	IkIsIGVpZ2h0LiI=
dealer-woman-older	bingo-9	8	IkIsIG5pbmUuIg==
dealer-woman-older	bingo-10	7	IkIsIHRlbi4i
dealer-woman-older	bingo-11	12	IkxlZ3MgZWxldmVuISI=
dealer-woman-older	bingo-12	10	IkIsIHR3ZWx2ZS4i
dealer-woman-older	bingo-13	12	IkIsIHRoaXJ0ZWVuLiI=
dealer-woman-older	bingo-14	12	IkIsIGZvdXJ0ZWVuLiI=
dealer-woman-older	bingo-15	11	IkIsIGZpZnRlZW4uIg==
dealer-woman-older	bingo-16	11	IkksIHNpeHRlZW4uIg==
dealer-woman-older	bingo-17	13	IkksIHNldmVudGVlbi4i
dealer-woman-older	bingo-18	12	IkksIGVpZ2h0ZWVuLiI=
dealer-woman-older	bingo-19	12	IkksIG5pbmV0ZWVuLiI=
dealer-woman-older	bingo-20	10	IkksIHR3ZW50eS4i
dealer-woman-older	bingo-21	14	IkksIHR3ZW50eS1vbmUuIg==
dealer-woman-older	bingo-22	29	IlR3byBsaXR0bGUgZHVja3MsIHR3ZW50eS10d28hIg==
dealer-woman-older	bingo-23	16	IkksIHR3ZW50eS10aHJlZS4i
dealer-woman-older	bingo-24	15	IkksIHR3ZW50eS1mb3VyLiI=
dealer-woman-older	bingo-25	15	IkksIHR3ZW50eS1maXZlLiI=
dealer-woman-older	bingo-26	14	IkksIHR3ZW50eS1zaXguIg==
dealer-woman-older	bingo-27	16	IkksIHR3ZW50eS1zZXZlbi4i
dealer-woman-older	bingo-28	16	IkksIHR3ZW50eS1laWdodC4i
dealer-woman-older	bingo-29	15	IkksIHR3ZW50eS1uaW5lLiI=
dealer-woman-older	bingo-30	10	IkksIHRoaXJ0eS4i
dealer-woman-older	bingo-31	14	Ik4sIHRoaXJ0eS1vbmUuIg==
dealer-woman-older	bingo-32	14	Ik4sIHRoaXJ0eS10d28uIg==
dealer-woman-older	bingo-33	16	Ik4sIHRoaXJ0eS10aHJlZS4i
dealer-woman-older	bingo-34	15	Ik4sIHRoaXJ0eS1mb3VyLiI=
dealer-woman-older	bingo-35	15	Ik4sIHRoaXJ0eS1maXZlLiI=
dealer-woman-older	bingo-36	14	Ik4sIHRoaXJ0eS1zaXguIg==
dealer-woman-older	bingo-37	16	Ik4sIHRoaXJ0eS1zZXZlbi4i
dealer-woman-older	bingo-38	16	Ik4sIHRoaXJ0eS1laWdodC4i
dealer-woman-older	bingo-39	15	Ik4sIHRoaXJ0eS1uaW5lLiI=
dealer-woman-older	bingo-40	9	Ik4sIGZvcnR5LiI=
dealer-woman-older	bingo-41	13	Ik4sIGZvcnR5LW9uZS4i
dealer-woman-older	bingo-42	13	Ik4sIGZvcnR5LXR3by4i
dealer-woman-older	bingo-43	15	Ik4sIGZvcnR5LXRocmVlLiI=
dealer-woman-older	bingo-44	14	Ik4sIGZvcnR5LWZvdXIuIg==
dealer-woman-older	bingo-45	26	IkhhbGZ3YXkgdGhlcmUsIGZvcnR5LWZpdmUhIg==
dealer-woman-older	bingo-46	13	IkcsIGZvcnR5LXNpeC4i
dealer-woman-older	bingo-47	15	IkcsIGZvcnR5LXNldmVuLiI=
dealer-woman-older	bingo-48	15	IkcsIGZvcnR5LWVpZ2h0LiI=
dealer-woman-older	bingo-49	14	IkcsIGZvcnR5LW5pbmUuIg==
dealer-woman-older	bingo-50	9	IkcsIGZpZnR5LiI=
dealer-woman-older	bingo-51	13	IkcsIGZpZnR5LW9uZS4i
dealer-woman-older	bingo-52	13	IkcsIGZpZnR5LXR3by4i
dealer-woman-older	bingo-53	15	IkcsIGZpZnR5LXRocmVlLiI=
dealer-woman-older	bingo-54	14	IkcsIGZpZnR5LWZvdXIuIg==
dealer-woman-older	bingo-55	14	IkcsIGZpZnR5LWZpdmUuIg==
dealer-woman-older	bingo-56	13	IkcsIGZpZnR5LXNpeC4i
dealer-woman-older	bingo-57	15	IkcsIGZpZnR5LXNldmVuLiI=
dealer-woman-older	bingo-58	15	IkcsIGZpZnR5LWVpZ2h0LiI=
dealer-woman-older	bingo-59	14	IkcsIGZpZnR5LW5pbmUuIg==
dealer-woman-older	bingo-60	9	IkcsIHNpeHR5LiI=
dealer-woman-older	bingo-61	13	Ik8sIHNpeHR5LW9uZS4i
dealer-woman-older	bingo-62	13	Ik8sIHNpeHR5LXR3by4i
dealer-woman-older	bingo-63	15	Ik8sIHNpeHR5LXRocmVlLiI=
dealer-woman-older	bingo-64	14	Ik8sIHNpeHR5LWZvdXIuIg==
dealer-woman-older	bingo-65	14	Ik8sIHNpeHR5LWZpdmUuIg==
dealer-woman-older	bingo-66	26	IkNsaWNrZXR5LWNsaWNrLCBzaXh0eS1zaXghIg==
dealer-woman-older	bingo-67	15	Ik8sIHNpeHR5LXNldmVuLiI=
dealer-woman-older	bingo-68	15	Ik8sIHNpeHR5LWVpZ2h0LiI=
dealer-woman-older	bingo-69	14	Ik8sIHNpeHR5LW5pbmUuIg==
dealer-woman-older	bingo-70	11	Ik8sIHNldmVudHkuIg==
dealer-woman-older	bingo-71	15	Ik8sIHNldmVudHktb25lLiI=
dealer-woman-older	bingo-72	15	Ik8sIHNldmVudHktdHdvLiI=
dealer-woman-older	bingo-73	17	Ik8sIHNldmVudHktdGhyZWUuIg==
dealer-woman-older	bingo-74	16	Ik8sIHNldmVudHktZm91ci4i
dealer-woman-older	bingo-75	16	Ik8sIHNldmVudHktZml2ZS4i
dealer-woman-older	keno-start	20	IkhlcmUgY29tZSB0aGUgYmFsbHMuIg==
dealer-woman-older	keno-done	34	IlRoYXTigJlzIHR3ZW50eS4gQ2hlY2sgeW91ciB0aWNrZXRzLiI=
dealer-woman-older	keno-1	4	Ik9uZS4i
dealer-woman-older	keno-2	4	IlR3by4i
dealer-woman-older	keno-3	6	IlRocmVlLiI=
dealer-woman-older	keno-4	5	IkZvdXIuIg==
dealer-woman-older	keno-5	5	IkZpdmUuIg==
dealer-woman-older	keno-6	4	IlNpeC4i
dealer-woman-older	keno-7	6	IlNldmVuLiI=
dealer-woman-older	keno-8	6	IkVpZ2h0LiI=
dealer-woman-older	keno-9	5	Ik5pbmUuIg==
dealer-woman-older	keno-10	4	IlRlbi4i
dealer-woman-older	keno-11	7	IkVsZXZlbi4i
dealer-woman-older	keno-12	7	IlR3ZWx2ZS4i
dealer-woman-older	keno-13	9	IlRoaXJ0ZWVuLiI=
dealer-woman-older	keno-14	9	IkZvdXJ0ZWVuLiI=
dealer-woman-older	keno-15	8	IkZpZnRlZW4uIg==
dealer-woman-older	keno-16	8	IlNpeHRlZW4uIg==
dealer-woman-older	keno-17	10	IlNldmVudGVlbi4i
dealer-woman-older	keno-18	9	IkVpZ2h0ZWVuLiI=
dealer-woman-older	keno-19	9	Ik5pbmV0ZWVuLiI=
dealer-woman-older	keno-20	7	IlR3ZW50eS4i
dealer-woman-older	keno-21	11	IlR3ZW50eS1vbmUuIg==
dealer-woman-older	keno-22	11	IlR3ZW50eS10d28uIg==
dealer-woman-older	keno-23	13	IlR3ZW50eS10aHJlZS4i
dealer-woman-older	keno-24	12	IlR3ZW50eS1mb3VyLiI=
dealer-woman-older	keno-25	12	IlR3ZW50eS1maXZlLiI=
dealer-woman-older	keno-26	11	IlR3ZW50eS1zaXguIg==
dealer-woman-older	keno-27	13	IlR3ZW50eS1zZXZlbi4i
dealer-woman-older	keno-28	13	IlR3ZW50eS1laWdodC4i
dealer-woman-older	keno-29	12	IlR3ZW50eS1uaW5lLiI=
dealer-woman-older	keno-30	7	IlRoaXJ0eS4i
dealer-woman-older	keno-31	11	IlRoaXJ0eS1vbmUuIg==
dealer-woman-older	keno-32	11	IlRoaXJ0eS10d28uIg==
dealer-woman-older	keno-33	13	IlRoaXJ0eS10aHJlZS4i
dealer-woman-older	keno-34	12	IlRoaXJ0eS1mb3VyLiI=
dealer-woman-older	keno-35	12	IlRoaXJ0eS1maXZlLiI=
dealer-woman-older	keno-36	11	IlRoaXJ0eS1zaXguIg==
dealer-woman-older	keno-37	13	IlRoaXJ0eS1zZXZlbi4i
dealer-woman-older	keno-38	13	IlRoaXJ0eS1laWdodC4i
dealer-woman-older	keno-39	12	IlRoaXJ0eS1uaW5lLiI=
dealer-woman-older	keno-40	6	IkZvcnR5LiI=
dealer-woman-older	keno-41	10	IkZvcnR5LW9uZS4i
dealer-woman-older	keno-42	10	IkZvcnR5LXR3by4i
dealer-woman-older	keno-43	12	IkZvcnR5LXRocmVlLiI=
dealer-woman-older	keno-44	11	IkZvcnR5LWZvdXIuIg==
dealer-woman-older	keno-45	11	IkZvcnR5LWZpdmUuIg==
dealer-woman-older	keno-46	10	IkZvcnR5LXNpeC4i
dealer-woman-older	keno-47	12	IkZvcnR5LXNldmVuLiI=
dealer-woman-older	keno-48	12	IkZvcnR5LWVpZ2h0LiI=
dealer-woman-older	keno-49	11	IkZvcnR5LW5pbmUuIg==
dealer-woman-older	keno-50	6	IkZpZnR5LiI=
dealer-woman-older	keno-51	10	IkZpZnR5LW9uZS4i
dealer-woman-older	keno-52	10	IkZpZnR5LXR3by4i
dealer-woman-older	keno-53	12	IkZpZnR5LXRocmVlLiI=
dealer-woman-older	keno-54	11	IkZpZnR5LWZvdXIuIg==
dealer-woman-older	keno-55	11	IkZpZnR5LWZpdmUuIg==
dealer-woman-older	keno-56	10	IkZpZnR5LXNpeC4i
dealer-woman-older	keno-57	12	IkZpZnR5LXNldmVuLiI=
dealer-woman-older	keno-58	12	IkZpZnR5LWVpZ2h0LiI=
dealer-woman-older	keno-59	11	IkZpZnR5LW5pbmUuIg==
dealer-woman-older	keno-60	6	IlNpeHR5LiI=
dealer-woman-older	keno-61	10	IlNpeHR5LW9uZS4i
dealer-woman-older	keno-62	10	IlNpeHR5LXR3by4i
dealer-woman-older	keno-63	12	IlNpeHR5LXRocmVlLiI=
dealer-woman-older	keno-64	11	IlNpeHR5LWZvdXIuIg==
dealer-woman-older	keno-65	11	IlNpeHR5LWZpdmUuIg==
dealer-woman-older	keno-66	10	IlNpeHR5LXNpeC4i
dealer-woman-older	keno-67	12	IlNpeHR5LXNldmVuLiI=
dealer-woman-older	keno-68	12	IlNpeHR5LWVpZ2h0LiI=
dealer-woman-older	keno-69	11	IlNpeHR5LW5pbmUuIg==
dealer-woman-older	keno-70	8	IlNldmVudHkuIg==
dealer-woman-older	keno-71	12	IlNldmVudHktb25lLiI=
dealer-woman-older	keno-72	12	IlNldmVudHktdHdvLiI=
dealer-woman-older	keno-73	14	IlNldmVudHktdGhyZWUuIg==
dealer-woman-older	keno-74	13	IlNldmVudHktZm91ci4i
dealer-woman-older	keno-75	13	IlNldmVudHktZml2ZS4i
dealer-woman-older	keno-76	12	IlNldmVudHktc2l4LiI=
dealer-woman-older	keno-77	14	IlNldmVudHktc2V2ZW4uIg==
dealer-woman-older	keno-78	14	IlNldmVudHktZWlnaHQuIg==
dealer-woman-older	keno-79	13	IlNldmVudHktbmluZS4i
dealer-woman-older	keno-80	7	IkVpZ2h0eS4i
red-man-young	drafted-1	25	IkxldOKAmXMgZ28hIFB1dCBtZSB0byB3b3JrLiI=
red-man-young	drafted-2	31	Ikdvb2QgcGljay4gWW91IHdvbuKAmXQgcmVncmV0IGl0LiI=
red-man-young	drafted-3	28	IknigJltIGluLiBQb2ludCBtZSBhdCBhIHRhYmxlLiI=
red-man-young	love-1	39	Ik9oLCBub3cgd2XigJlyZSB0YWxraW5nLiBUaGlzIGlzIG15IGdhbWUuIg==
red-man-young	love-2	31	Ik15IGZhdm91cml0ZSB0YWJsZS4gV2F0Y2ggdGhpcy4i
red-man-young	hate-1	39	IlRoaXM/IFJlYWxseT8gRmluZSwgYnV0IGRvbuKAmXQgYmxhbWUgbWUuIg==
red-man-young	hate-2	37	Ik5vdCBteSBnYW1lLCBidXQgSeKAmWxsIGdpdmUgaXQgYSBzaG90LiI=
red-man-young	bench	44	IlRha2luZyBhIGJyZWF0aGVyLiBDYWxsIG1lIHdoZW4geW91IG5lZWQgbWUuIg==
red-man-young	hot-1	20	IknigJltIG9uIGZpcmUgdG9uaWdodCEi
red-man-young	hot-2	32	IkNoaXBzIGFyZSBzdGFja2luZyB1cCBvdmVyIGhlcmUhIg==
red-man-young	cold-1	32	IlJvdWdoIHNlc3Npb24uIEnigJlsbCBnZXQgaXQgYmFjay4i
red-man-young	cold-2	24	IlRoZSBjYXJkcyBoYXRlIG1lIHRvZGF5LiI=
red-man-young	broke	45	IknigJltIHRhcHBlZCBvdXQuIEhhZCB0byBib3Jyb3cgZnJvbSB0aGUgaG91c2UuIg==
red-man-young	team-win	35	IlRoYXTigJlzIG91ciBtb250aCEgR3JlYXQgd29yaywgdGVhbSEi
red-man-young	ask-1	55	IkhleSBib3NzLCBJ4oCZbSBydW5uaW5nIGxvdy4gQ2FuIHlvdSBzcG90IG1lIGEgZmV3IGNoaXBzPyI=
red-man-young	ask-2	60	IlJvdWdoIG5pZ2h0LiBMZW5kIG1lIHNvbWUgY2hpcHM/IEnigJlsbCBwYXkgeW91IGJhY2ssIHByb21pc2UuIg==
red-man-young	thanks	40	IllvdeKAmXJlIGEgbGlmZXNhdmVyLiBJIHdvbuKAmXQgZm9yZ2V0IHRoaXMuIg==
red-man-young	no-thanks	28	IkZpbmUuIEnigJlsbCBnbyBhc2sgdGhlIGhvdXNlLiI=
red-man-young	repay	74	IlRvbGQgeW91IEnigJlkIHBheSB5b3UgYmFjay4gVGhlcmXigJlzIGEgbGl0dGxlIHNvbWV0aGluZyBleHRyYSBpbiB0aGVyZSwgdG9vLiI=
red-man-older	drafted-1	25	IkxldOKAmXMgZ28hIFB1dCBtZSB0byB3b3JrLiI=
red-man-older	drafted-2	31	Ikdvb2QgcGljay4gWW91IHdvbuKAmXQgcmVncmV0IGl0LiI=
red-man-older	drafted-3	28	IknigJltIGluLiBQb2ludCBtZSBhdCBhIHRhYmxlLiI=
red-man-older	love-1	39	Ik9oLCBub3cgd2XigJlyZSB0YWxraW5nLiBUaGlzIGlzIG15IGdhbWUuIg==
red-man-older	love-2	31	Ik15IGZhdm91cml0ZSB0YWJsZS4gV2F0Y2ggdGhpcy4i
red-man-older	hate-1	39	IlRoaXM/IFJlYWxseT8gRmluZSwgYnV0IGRvbuKAmXQgYmxhbWUgbWUuIg==
red-man-older	hate-2	37	Ik5vdCBteSBnYW1lLCBidXQgSeKAmWxsIGdpdmUgaXQgYSBzaG90LiI=
red-man-older	bench	44	IlRha2luZyBhIGJyZWF0aGVyLiBDYWxsIG1lIHdoZW4geW91IG5lZWQgbWUuIg==
red-man-older	hot-1	20	IknigJltIG9uIGZpcmUgdG9uaWdodCEi
red-man-older	hot-2	32	IkNoaXBzIGFyZSBzdGFja2luZyB1cCBvdmVyIGhlcmUhIg==
red-man-older	cold-1	32	IlJvdWdoIHNlc3Npb24uIEnigJlsbCBnZXQgaXQgYmFjay4i
red-man-older	cold-2	24	IlRoZSBjYXJkcyBoYXRlIG1lIHRvZGF5LiI=
red-man-older	broke	45	IknigJltIHRhcHBlZCBvdXQuIEhhZCB0byBib3Jyb3cgZnJvbSB0aGUgaG91c2UuIg==
red-man-older	team-win	35	IlRoYXTigJlzIG91ciBtb250aCEgR3JlYXQgd29yaywgdGVhbSEi
red-man-older	ask-1	55	IkhleSBib3NzLCBJ4oCZbSBydW5uaW5nIGxvdy4gQ2FuIHlvdSBzcG90IG1lIGEgZmV3IGNoaXBzPyI=
red-man-older	ask-2	60	IlJvdWdoIG5pZ2h0LiBMZW5kIG1lIHNvbWUgY2hpcHM/IEnigJlsbCBwYXkgeW91IGJhY2ssIHByb21pc2UuIg==
red-man-older	thanks	40	IllvdeKAmXJlIGEgbGlmZXNhdmVyLiBJIHdvbuKAmXQgZm9yZ2V0IHRoaXMuIg==
red-man-older	no-thanks	28	IkZpbmUuIEnigJlsbCBnbyBhc2sgdGhlIGhvdXNlLiI=
red-man-older	repay	74	IlRvbGQgeW91IEnigJlkIHBheSB5b3UgYmFjay4gVGhlcmXigJlzIGEgbGl0dGxlIHNvbWV0aGluZyBleHRyYSBpbiB0aGVyZSwgdG9vLiI=
red-woman-young	drafted-1	25	IkxldOKAmXMgZ28hIFB1dCBtZSB0byB3b3JrLiI=
red-woman-young	drafted-2	31	Ikdvb2QgcGljay4gWW91IHdvbuKAmXQgcmVncmV0IGl0LiI=
red-woman-young	drafted-3	28	IknigJltIGluLiBQb2ludCBtZSBhdCBhIHRhYmxlLiI=
red-woman-young	love-1	39	Ik9oLCBub3cgd2XigJlyZSB0YWxraW5nLiBUaGlzIGlzIG15IGdhbWUuIg==
red-woman-young	love-2	31	Ik15IGZhdm91cml0ZSB0YWJsZS4gV2F0Y2ggdGhpcy4i
red-woman-young	hate-1	39	IlRoaXM/IFJlYWxseT8gRmluZSwgYnV0IGRvbuKAmXQgYmxhbWUgbWUuIg==
red-woman-young	hate-2	37	Ik5vdCBteSBnYW1lLCBidXQgSeKAmWxsIGdpdmUgaXQgYSBzaG90LiI=
red-woman-young	bench	44	IlRha2luZyBhIGJyZWF0aGVyLiBDYWxsIG1lIHdoZW4geW91IG5lZWQgbWUuIg==
red-woman-young	hot-1	20	IknigJltIG9uIGZpcmUgdG9uaWdodCEi
red-woman-young	hot-2	32	IkNoaXBzIGFyZSBzdGFja2luZyB1cCBvdmVyIGhlcmUhIg==
red-woman-young	cold-1	32	IlJvdWdoIHNlc3Npb24uIEnigJlsbCBnZXQgaXQgYmFjay4i
red-woman-young	cold-2	24	IlRoZSBjYXJkcyBoYXRlIG1lIHRvZGF5LiI=
red-woman-young	broke	45	IknigJltIHRhcHBlZCBvdXQuIEhhZCB0byBib3Jyb3cgZnJvbSB0aGUgaG91c2UuIg==
red-woman-young	team-win	35	IlRoYXTigJlzIG91ciBtb250aCEgR3JlYXQgd29yaywgdGVhbSEi
red-woman-young	ask-1	55	IkhleSBib3NzLCBJ4oCZbSBydW5uaW5nIGxvdy4gQ2FuIHlvdSBzcG90IG1lIGEgZmV3IGNoaXBzPyI=
red-woman-young	ask-2	60	IlJvdWdoIG5pZ2h0LiBMZW5kIG1lIHNvbWUgY2hpcHM/IEnigJlsbCBwYXkgeW91IGJhY2ssIHByb21pc2UuIg==
red-woman-young	thanks	40	IllvdeKAmXJlIGEgbGlmZXNhdmVyLiBJIHdvbuKAmXQgZm9yZ2V0IHRoaXMuIg==
red-woman-young	no-thanks	28	IkZpbmUuIEnigJlsbCBnbyBhc2sgdGhlIGhvdXNlLiI=
red-woman-young	repay	74	IlRvbGQgeW91IEnigJlkIHBheSB5b3UgYmFjay4gVGhlcmXigJlzIGEgbGl0dGxlIHNvbWV0aGluZyBleHRyYSBpbiB0aGVyZSwgdG9vLiI=
red-woman-older	drafted-1	25	IkxldOKAmXMgZ28hIFB1dCBtZSB0byB3b3JrLiI=
red-woman-older	drafted-2	31	Ikdvb2QgcGljay4gWW91IHdvbuKAmXQgcmVncmV0IGl0LiI=
red-woman-older	drafted-3	28	IknigJltIGluLiBQb2ludCBtZSBhdCBhIHRhYmxlLiI=
red-woman-older	love-1	39	Ik9oLCBub3cgd2XigJlyZSB0YWxraW5nLiBUaGlzIGlzIG15IGdhbWUuIg==
red-woman-older	love-2	31	Ik15IGZhdm91cml0ZSB0YWJsZS4gV2F0Y2ggdGhpcy4i
red-woman-older	hate-1	39	IlRoaXM/IFJlYWxseT8gRmluZSwgYnV0IGRvbuKAmXQgYmxhbWUgbWUuIg==
red-woman-older	hate-2	37	Ik5vdCBteSBnYW1lLCBidXQgSeKAmWxsIGdpdmUgaXQgYSBzaG90LiI=
red-woman-older	bench	44	IlRha2luZyBhIGJyZWF0aGVyLiBDYWxsIG1lIHdoZW4geW91IG5lZWQgbWUuIg==
red-woman-older	hot-1	20	IknigJltIG9uIGZpcmUgdG9uaWdodCEi
red-woman-older	hot-2	32	IkNoaXBzIGFyZSBzdGFja2luZyB1cCBvdmVyIGhlcmUhIg==
red-woman-older	cold-1	32	IlJvdWdoIHNlc3Npb24uIEnigJlsbCBnZXQgaXQgYmFjay4i
red-woman-older	cold-2	24	IlRoZSBjYXJkcyBoYXRlIG1lIHRvZGF5LiI=
red-woman-older	broke	45	IknigJltIHRhcHBlZCBvdXQuIEhhZCB0byBib3Jyb3cgZnJvbSB0aGUgaG91c2UuIg==
red-woman-older	team-win	35	IlRoYXTigJlzIG91ciBtb250aCEgR3JlYXQgd29yaywgdGVhbSEi
red-woman-older	ask-1	55	IkhleSBib3NzLCBJ4oCZbSBydW5uaW5nIGxvdy4gQ2FuIHlvdSBzcG90IG1lIGEgZmV3IGNoaXBzPyI=
red-woman-older	ask-2	60	IlJvdWdoIG5pZ2h0LiBMZW5kIG1lIHNvbWUgY2hpcHM/IEnigJlsbCBwYXkgeW91IGJhY2ssIHByb21pc2UuIg==
red-woman-older	thanks	40	IllvdeKAmXJlIGEgbGlmZXNhdmVyLiBJIHdvbuKAmXQgZm9yZ2V0IHRoaXMuIg==
red-woman-older	no-thanks	28	IkZpbmUuIEnigJlsbCBnbyBhc2sgdGhlIGhvdXNlLiI=
red-woman-older	repay	74	IlRvbGQgeW91IEnigJlkIHBheSB5b3UgYmFjay4gVGhlcmXigJlzIGEgbGl0dGxlIHNvbWV0aGluZyBleHRyYSBpbiB0aGVyZSwgdG9vLiI=
blue-man-young	drafted-1	25	IkxldOKAmXMgZ28hIFB1dCBtZSB0byB3b3JrLiI=
blue-man-young	drafted-2	31	Ikdvb2QgcGljay4gWW91IHdvbuKAmXQgcmVncmV0IGl0LiI=
blue-man-young	drafted-3	28	IknigJltIGluLiBQb2ludCBtZSBhdCBhIHRhYmxlLiI=
blue-man-young	love-1	39	Ik9oLCBub3cgd2XigJlyZSB0YWxraW5nLiBUaGlzIGlzIG15IGdhbWUuIg==
blue-man-young	love-2	31	Ik15IGZhdm91cml0ZSB0YWJsZS4gV2F0Y2ggdGhpcy4i
blue-man-young	hate-1	39	IlRoaXM/IFJlYWxseT8gRmluZSwgYnV0IGRvbuKAmXQgYmxhbWUgbWUuIg==
blue-man-young	hate-2	37	Ik5vdCBteSBnYW1lLCBidXQgSeKAmWxsIGdpdmUgaXQgYSBzaG90LiI=
blue-man-young	bench	44	IlRha2luZyBhIGJyZWF0aGVyLiBDYWxsIG1lIHdoZW4geW91IG5lZWQgbWUuIg==
blue-man-young	hot-1	20	IknigJltIG9uIGZpcmUgdG9uaWdodCEi
blue-man-young	hot-2	32	IkNoaXBzIGFyZSBzdGFja2luZyB1cCBvdmVyIGhlcmUhIg==
blue-man-young	cold-1	32	IlJvdWdoIHNlc3Npb24uIEnigJlsbCBnZXQgaXQgYmFjay4i
blue-man-young	cold-2	24	IlRoZSBjYXJkcyBoYXRlIG1lIHRvZGF5LiI=
blue-man-young	broke	45	IknigJltIHRhcHBlZCBvdXQuIEhhZCB0byBib3Jyb3cgZnJvbSB0aGUgaG91c2UuIg==
blue-man-young	team-win	35	IlRoYXTigJlzIG91ciBtb250aCEgR3JlYXQgd29yaywgdGVhbSEi
blue-man-young	ask-1	55	IkhleSBib3NzLCBJ4oCZbSBydW5uaW5nIGxvdy4gQ2FuIHlvdSBzcG90IG1lIGEgZmV3IGNoaXBzPyI=
blue-man-young	ask-2	60	IlJvdWdoIG5pZ2h0LiBMZW5kIG1lIHNvbWUgY2hpcHM/IEnigJlsbCBwYXkgeW91IGJhY2ssIHByb21pc2UuIg==
blue-man-young	thanks	40	IllvdeKAmXJlIGEgbGlmZXNhdmVyLiBJIHdvbuKAmXQgZm9yZ2V0IHRoaXMuIg==
blue-man-young	no-thanks	28	IkZpbmUuIEnigJlsbCBnbyBhc2sgdGhlIGhvdXNlLiI=
blue-man-young	repay	74	IlRvbGQgeW91IEnigJlkIHBheSB5b3UgYmFjay4gVGhlcmXigJlzIGEgbGl0dGxlIHNvbWV0aGluZyBleHRyYSBpbiB0aGVyZSwgdG9vLiI=
blue-man-older	drafted-1	25	IkxldOKAmXMgZ28hIFB1dCBtZSB0byB3b3JrLiI=
blue-man-older	drafted-2	31	Ikdvb2QgcGljay4gWW91IHdvbuKAmXQgcmVncmV0IGl0LiI=
blue-man-older	drafted-3	28	IknigJltIGluLiBQb2ludCBtZSBhdCBhIHRhYmxlLiI=
blue-man-older	love-1	39	Ik9oLCBub3cgd2XigJlyZSB0YWxraW5nLiBUaGlzIGlzIG15IGdhbWUuIg==
blue-man-older	love-2	31	Ik15IGZhdm91cml0ZSB0YWJsZS4gV2F0Y2ggdGhpcy4i
blue-man-older	hate-1	39	IlRoaXM/IFJlYWxseT8gRmluZSwgYnV0IGRvbuKAmXQgYmxhbWUgbWUuIg==
blue-man-older	hate-2	37	Ik5vdCBteSBnYW1lLCBidXQgSeKAmWxsIGdpdmUgaXQgYSBzaG90LiI=
blue-man-older	bench	44	IlRha2luZyBhIGJyZWF0aGVyLiBDYWxsIG1lIHdoZW4geW91IG5lZWQgbWUuIg==
blue-man-older	hot-1	20	IknigJltIG9uIGZpcmUgdG9uaWdodCEi
blue-man-older	hot-2	32	IkNoaXBzIGFyZSBzdGFja2luZyB1cCBvdmVyIGhlcmUhIg==
blue-man-older	cold-1	32	IlJvdWdoIHNlc3Npb24uIEnigJlsbCBnZXQgaXQgYmFjay4i
blue-man-older	cold-2	24	IlRoZSBjYXJkcyBoYXRlIG1lIHRvZGF5LiI=
blue-man-older	broke	45	IknigJltIHRhcHBlZCBvdXQuIEhhZCB0byBib3Jyb3cgZnJvbSB0aGUgaG91c2UuIg==
blue-man-older	team-win	35	IlRoYXTigJlzIG91ciBtb250aCEgR3JlYXQgd29yaywgdGVhbSEi
blue-man-older	ask-1	55	IkhleSBib3NzLCBJ4oCZbSBydW5uaW5nIGxvdy4gQ2FuIHlvdSBzcG90IG1lIGEgZmV3IGNoaXBzPyI=
blue-man-older	ask-2	60	IlJvdWdoIG5pZ2h0LiBMZW5kIG1lIHNvbWUgY2hpcHM/IEnigJlsbCBwYXkgeW91IGJhY2ssIHByb21pc2UuIg==
blue-man-older	thanks	40	IllvdeKAmXJlIGEgbGlmZXNhdmVyLiBJIHdvbuKAmXQgZm9yZ2V0IHRoaXMuIg==
blue-man-older	no-thanks	28	IkZpbmUuIEnigJlsbCBnbyBhc2sgdGhlIGhvdXNlLiI=
blue-man-older	repay	74	IlRvbGQgeW91IEnigJlkIHBheSB5b3UgYmFjay4gVGhlcmXigJlzIGEgbGl0dGxlIHNvbWV0aGluZyBleHRyYSBpbiB0aGVyZSwgdG9vLiI=
blue-woman-young	drafted-1	25	IkxldOKAmXMgZ28hIFB1dCBtZSB0byB3b3JrLiI=
blue-woman-young	drafted-2	31	Ikdvb2QgcGljay4gWW91IHdvbuKAmXQgcmVncmV0IGl0LiI=
blue-woman-young	drafted-3	28	IknigJltIGluLiBQb2ludCBtZSBhdCBhIHRhYmxlLiI=
blue-woman-young	love-1	39	Ik9oLCBub3cgd2XigJlyZSB0YWxraW5nLiBUaGlzIGlzIG15IGdhbWUuIg==
blue-woman-young	love-2	31	Ik15IGZhdm91cml0ZSB0YWJsZS4gV2F0Y2ggdGhpcy4i
blue-woman-young	hate-1	39	IlRoaXM/IFJlYWxseT8gRmluZSwgYnV0IGRvbuKAmXQgYmxhbWUgbWUuIg==
blue-woman-young	hate-2	37	Ik5vdCBteSBnYW1lLCBidXQgSeKAmWxsIGdpdmUgaXQgYSBzaG90LiI=
blue-woman-young	bench	44	IlRha2luZyBhIGJyZWF0aGVyLiBDYWxsIG1lIHdoZW4geW91IG5lZWQgbWUuIg==
blue-woman-young	hot-1	20	IknigJltIG9uIGZpcmUgdG9uaWdodCEi
blue-woman-young	hot-2	32	IkNoaXBzIGFyZSBzdGFja2luZyB1cCBvdmVyIGhlcmUhIg==
blue-woman-young	cold-1	32	IlJvdWdoIHNlc3Npb24uIEnigJlsbCBnZXQgaXQgYmFjay4i
blue-woman-young	cold-2	24	IlRoZSBjYXJkcyBoYXRlIG1lIHRvZGF5LiI=
blue-woman-young	broke	45	IknigJltIHRhcHBlZCBvdXQuIEhhZCB0byBib3Jyb3cgZnJvbSB0aGUgaG91c2UuIg==
blue-woman-young	team-win	35	IlRoYXTigJlzIG91ciBtb250aCEgR3JlYXQgd29yaywgdGVhbSEi
blue-woman-young	ask-1	55	IkhleSBib3NzLCBJ4oCZbSBydW5uaW5nIGxvdy4gQ2FuIHlvdSBzcG90IG1lIGEgZmV3IGNoaXBzPyI=
blue-woman-young	ask-2	60	IlJvdWdoIG5pZ2h0LiBMZW5kIG1lIHNvbWUgY2hpcHM/IEnigJlsbCBwYXkgeW91IGJhY2ssIHByb21pc2UuIg==
blue-woman-young	thanks	40	IllvdeKAmXJlIGEgbGlmZXNhdmVyLiBJIHdvbuKAmXQgZm9yZ2V0IHRoaXMuIg==
blue-woman-young	no-thanks	28	IkZpbmUuIEnigJlsbCBnbyBhc2sgdGhlIGhvdXNlLiI=
blue-woman-young	repay	74	IlRvbGQgeW91IEnigJlkIHBheSB5b3UgYmFjay4gVGhlcmXigJlzIGEgbGl0dGxlIHNvbWV0aGluZyBleHRyYSBpbiB0aGVyZSwgdG9vLiI=
blue-woman-older	drafted-1	25	IkxldOKAmXMgZ28hIFB1dCBtZSB0byB3b3JrLiI=
blue-woman-older	drafted-2	31	Ikdvb2QgcGljay4gWW91IHdvbuKAmXQgcmVncmV0IGl0LiI=
blue-woman-older	drafted-3	28	IknigJltIGluLiBQb2ludCBtZSBhdCBhIHRhYmxlLiI=
blue-woman-older	love-1	39	Ik9oLCBub3cgd2XigJlyZSB0YWxraW5nLiBUaGlzIGlzIG15IGdhbWUuIg==
blue-woman-older	love-2	31	Ik15IGZhdm91cml0ZSB0YWJsZS4gV2F0Y2ggdGhpcy4i
blue-woman-older	hate-1	39	IlRoaXM/IFJlYWxseT8gRmluZSwgYnV0IGRvbuKAmXQgYmxhbWUgbWUuIg==
blue-woman-older	hate-2	37	Ik5vdCBteSBnYW1lLCBidXQgSeKAmWxsIGdpdmUgaXQgYSBzaG90LiI=
blue-woman-older	bench	44	IlRha2luZyBhIGJyZWF0aGVyLiBDYWxsIG1lIHdoZW4geW91IG5lZWQgbWUuIg==
blue-woman-older	hot-1	20	IknigJltIG9uIGZpcmUgdG9uaWdodCEi
blue-woman-older	hot-2	32	IkNoaXBzIGFyZSBzdGFja2luZyB1cCBvdmVyIGhlcmUhIg==
blue-woman-older	cold-1	32	IlJvdWdoIHNlc3Npb24uIEnigJlsbCBnZXQgaXQgYmFjay4i
blue-woman-older	cold-2	24	IlRoZSBjYXJkcyBoYXRlIG1lIHRvZGF5LiI=
blue-woman-older	broke	45	IknigJltIHRhcHBlZCBvdXQuIEhhZCB0byBib3Jyb3cgZnJvbSB0aGUgaG91c2UuIg==
blue-woman-older	team-win	35	IlRoYXTigJlzIG91ciBtb250aCEgR3JlYXQgd29yaywgdGVhbSEi
blue-woman-older	ask-1	55	IkhleSBib3NzLCBJ4oCZbSBydW5uaW5nIGxvdy4gQ2FuIHlvdSBzcG90IG1lIGEgZmV3IGNoaXBzPyI=
blue-woman-older	ask-2	60	IlJvdWdoIG5pZ2h0LiBMZW5kIG1lIHNvbWUgY2hpcHM/IEnigJlsbCBwYXkgeW91IGJhY2ssIHByb21pc2UuIg==
blue-woman-older	thanks	40	IllvdeKAmXJlIGEgbGlmZXNhdmVyLiBJIHdvbuKAmXQgZm9yZ2V0IHRoaXMuIg==
blue-woman-older	no-thanks	28	IkZpbmUuIEnigJlsbCBnbyBhc2sgdGhlIGhvdXNlLiI=
blue-woman-older	repay	74	IlRvbGQgeW91IEnigJlkIHBheSB5b3UgYmFjay4gVGhlcmXigJlzIGEgbGl0dGxlIHNvbWV0aGluZyBleHRyYSBpbiB0aGVyZSwgdG9vLiI=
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
  [[ -n "${SKIP[$slot]:-}" ]] && continue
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
