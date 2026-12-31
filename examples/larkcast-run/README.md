# One full run, as it happened

Larkcast is an invented podcast app with 41 English texts. An AI agent (Claude) followed `SKILL.md` for German, Russian and Polish on 30 December 2026. These are the files of that run.

| | German | Russian | Polish |
|---|---|---|---|
| Texts in the first draft | 41 | 41 | 41 |
| Refused by `apply` | 3 | 7 | 1 |
| of these: the text was wrong | 1 | 6 | 1 |
| of these: the passport was too strict | 2 | 1 | 0 |
| Changed by the translator, reading its own text again | 5 | 5 | 5 |
| Changed by a separate reader after that | 2 | 2 | 3 |

What was caught by the script:

- Russian: six plural texts had "1" or no number in the form that also speaks for 21. "Удалить выпуск" (delete episode) while 21 are selected.
- German and Polish: the "Unfollow" button was too long.
- The passport did not know "heruntergeladen" and "скачивать", and it insisted on "Wi-Fi" where German says WLAN. That was repaired in the passport, not in the text.

What reading found, after everything was green:

- German: the button "Folgen" (follow) stands on a page full of "Folgen" (episodes).
- Polish: "skończyłeś" (you finished) speaks only to men.
- Russian and Polish: "Read along" had become "read together with somebody".
- Russian: the tab and the button used two different words for downloads.
- Russian: "5 выпусков удалены" is a grammar mistake.

Then three fresh sessions of Claude, one per language, got only the output of `read` and the task from `SKILL.md`. They knew nothing about the first translation, and they still found 7 texts that the translator had read twice and liked:

- Polish: "Pobrane odcinki nadal działają" says that the episodes "still function".
- Russian: "нравится 1,25x" is "like 1.25x" word for word. People choose a speed, they do not like it.
- German: "Abbestellen" is for newsletters. The opposite of "Abonnieren" is "Abo beenden".

That is the reason why the second reader has to be somebody else.

Be fair to these numbers: the agent that translated also wrote the skill and knew the rules, and all readers are the same kind of model. No human native speaker has checked the result.

Files: `1-draft` is the first batch, `2-answer` what `apply` said, `3-repaired` the batch that passed, `4-second-reader` its own edits with reasons, `5-separate-reader` the edits of the fresh sessions. The result is in `../larkcast`.
