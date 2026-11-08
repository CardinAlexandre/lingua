# Lingua

[![CI](https://github.com/CardinAlexandre/lingua/actions/workflows/ci.yml/badge.svg)](https://github.com/CardinAlexandre/lingua/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-c8a96e.svg)](LICENSE)

**Correct, translate and rewrite text without leaving the page.** A Chrome extension and an installable mobile app, in vanilla JavaScript, with no backend and no runtime dependency.

![Text is selected in an email, "Corriger" is chosen, the mistakes are highlighted, then the text is replaced](docs/demo.gif)

| Extension popup | Mobile app |
|:---:|:---:|
| <img src="docs/popup.png" width="380" alt="Popup: corrected text with highlighted changes" /> | <img src="docs/mobile.png" width="250" alt="Mobile app: the same correction on a phone" /> |

The interface is in French.

## What Lingua does

- **Correct** spelling, grammar and conjugation, with every change highlighted
- **Translate** into 28 languages as you type, with the source language detected
- **Rewrite** in a neutral, punchy, casual or formal tone
- **Replace** the text right in the page, including in rich editors, with undo
- **Chat** with the model, and find your last 30 results

Answers are streamed as they are generated. They come from the [Groq](https://console.groq.com) API, using the user's own key.

## How it works

```mermaid
flowchart LR
    Page["Content script<br/>button and overlay"] -- port --> SW["Service worker<br/>groq.js"]
    Popup["Popup"] -- port --> SW
    SW -- "HTTPS, SSE stream" --> Groq["Groq API"]
    PWA["Mobile app"] --> Shim["chrome-shim.js<br/>same groq.js"]
    Shim -- "HTTPS, SSE stream" --> Groq
```

### Technical choices

| Problem | Solution |
|---|---|
| Website styles break the injected interface | It lives in a closed **Shadow DOM** |
| Replacing text without breaking undo, or editors such as Gmail | The text goes through the page's own editor, so `Ctrl+Z` keeps working |
| A quota runs out or a model is retired | **Automatic fallback** to the next model, skipping the one on cooldown |
| The text to process contains instructions for the AI | It is wrapped in tags and treated as content, which reduces the risk |
| The AI's answer could contain HTML | It is **escaped** before being displayed |
| The window is closed while text is being generated | The request is aborted, so no tokens are wasted |
| An extension and a mobile app to maintain | **One codebase**: `chrome-shim.js` stands in for the `chrome.*` APIs on the web |

## Privacy

- The API key stays on the device (`storage.local`) and is only sent to Groq.
- The text is sent to Groq when you run an action. With translation as you type, it is also sent each time you pause; this can be turned off in the settings.
- The history stays on the device. There is no server in between and no analytics.

## Install the extension

1. Download `lingua-extension-….zip` from the [latest release](https://github.com/CardinAlexandre/lingua/releases/latest) and unzip it into a folder you will keep.
2. Open `chrome://extensions/` and turn on **Developer mode**.
3. Click **Load unpacked** and select the `lingua` folder.
4. Open Lingua and paste a [Groq key](https://console.groq.com/keys). A free tier is available.

To update, replace the contents of the `lingua` folder with those of the new ZIP, then click ↻ in `chrome://extensions/`. Your key and settings are kept.

There are three ways to use it: the button that appears next to selected text, the right-click menu, or the popup (`Ctrl+Enter` to run).

## Mobile app

`web/` contains an installable app (PWA) with the features of the popup. It is a static site: publish the root of the repository over HTTPS and open `/web/`.

```bash
python -m http.server 8000     # then http://localhost:8000/web/
sh deploy/deploy.sh <ssh-host> # publishes it in an nginx container
```

## Tests

```bash
npm install
npm test                         # unit tests, with Node's test runner
npx playwright install chromium  # only once
npm run test:e2e                 # the extension loaded in a real Chromium
```

The end-to-end tests only mock Groq's answers, so no key is needed.

## Publishing a release

Update `version` in `extension/manifest.json`, merge into `main`, then push the matching tag:

```bash
git tag v1.3.0
git push origin v1.3.0
```

GitHub runs the tests, then publishes the release with the extension as a ZIP.

## Structure

```
extension/
├── content.js      Button, overlay and text replacement in the page
├── popup.js        Popup interface, reused by the mobile app
├── background.js   Service worker: right-click menu and answer stream
├── groq.js         Groq client: streaming, model selection, errors
├── shared.js       Languages, prompts, text comparison
└── api-key.js      Key storage
web/                Mobile app
tests/              Unit and end-to-end tests
deploy/             Mobile app deployment
```

## License

[MIT](LICENSE)
