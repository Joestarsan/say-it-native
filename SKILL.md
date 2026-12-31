---
name: say-it-native
description: Translate an app or a website into other languages, or check and fix the translations it already has. Use it before you write or edit any locale file, for requests like: translate my app, add Spanish, localize this project, add a language, update missing or outdated strings, are the German translations any good, make it say du instead of Sie. Finds mixed formal and informal tone (Sie or du, vous or tu, вы or ты), two names for one thing, leftover English, lost placeholders, wrong numbers and wrong plural forms. Works on Flutter .arb files and .json locale files (i18next, react-i18next, next-intl, FormatJS, ICU). You translate, a script checks every string, a second reader reads as a native speaker. No API key.
license: MIT
---

# say-it-native

You are the translator. `say-it-native.mjs` in this folder is the judge: it never translates, it tells you in words what is wrong, and it writes to the project only when a whole batch is right. Run it with Node 20 or newer and point it at the project:

    node <this folder>/say-it-native.mjs <command> --root <project>

If the person only wants to know how good their translations are, run `check` and stop at step 5. It needs no passport and changes nothing.

## 1. The passport, once per project

`init` writes `say-it-native.json`. Fill it in, then show it to the person:

- `about`: one or two sentences. What the app is, who uses it, how it talks.
- `address` for every language: `"formal"` or `"informal"`. `init` counts what the existing texts do. If they disagree, ask, do not guess.
- `glossary` for every language: the words the app is built of, the allowed translations next to them. A star covers endings: `"episode": ["Folge*"]`. Add separate stems when a word changes inside: `["pobr*", "pobier*"]`.
- `keep`: names that stay letter for letter in every language. Inside a language, `keep` lists words that may stay as they are ("Podcast", "Wi-Fi").
- `maxLength`: `{"tab*": 13}` for places that are really narrow.
- `breach`: extra words that prove the wrong tone. Needed for languages where `init` says it has no word list.

Set `"confirmed": true` only after the person agreed to tone and glossary. `apply` refuses to write before that.

## 2. Translate

`todo de` gives a batch: the texts, their descriptions, the rules for this language and the plural forms it needs. Read the screen code when a short text is unclear: "Open" can be a button or a state.

Write the batch as `{"key": "translation"}` to a file outside the translation folders. Translate the meaning, not the words. A button is what a button says in good apps of that language.

- Plurals: write every form listed under `plural.needed`, with the placeholder in each form that speaks for more than one number.
- i18next: write all keys listed under `write`, also the ones English does not have.
- Leave placeholders and tags as they are, but put them where the language wants them.

## 3. Apply and repair

`apply de batch.json`. When it refuses, nothing is written. Repair what it names and send the whole batch again. Do not bend a good sentence to silence a rule. If the rule is wrong, the passport is wrong:

- a missing word form belongs in the glossary
- a word that is the same in both languages belongs in `keep` of that language
- a real exception goes to `ignore`: `{"prompts.*": ["address"]}`

Tell the person about every change you make to tone, glossary or `ignore`. Repeat `todo` and `apply` until nothing is left.

## 4. The second reader

A clean check means the text is not broken. It does not mean it is good. For every language start a separate agent. If you cannot, start over with a fresh eye and say so in your report. Give it only the output of `read de` and this task, nothing about how the translation was made:

> You are a native speaker who uses this app for the first time. Read every translation as you would on the screen, the source is only there for the meaning. Find what a native would not say: word for word phrases, wrong grammar, wrong gender, two names for one thing, a word that means something else in this place. Do not rewrite what is already fine. Return only a JSON list of edits: `[{"key": "...", "text": "...", "why": "..."}]`. An empty list is a good answer.

The reader writes nothing to the project. Save its list and send it through the same `apply de edits.json`. If an edit is refused, repair or drop that edit. If an edit changes one plural form, look at the other forms of that text and give them the same wording.

## 5. Finish

For a new language, make sure the app loads it: the import, the list of supported locales, the language menu. Then run `check` for all languages. Errors must be zero. Read the warnings: "looks translated two ways" and "the same as the source" are questions, some answers are "yes, that is right". Report per language how many texts are new, what the second reader changed, and what you left open. Commit `say-it-native.json` and `say-it-native.lock.json` with the translations: the lock remembers which source text every translation was made from, so later changes show up in `todo`.

If the project translates through Crowdin, Weblate, Lokalise or Locize, files changed here can be overwritten. Say so before you start.
