# GenUIGPT
A new interaction paradigm for models and humans with GenUI.

GenUIGPT is a canvas-first prototype. A prompt creates a canvas, and related requests apply structured patches to existing cards. You can edit titles, text, and list items directly, check off tasks, or select a card and ask for a targeted change. The next model request includes the current canvas and direct edits since the last applied response.

## Run the web app

```sh
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000. Choose **体验免费示例** to try the built-in flow without a key. Open the settings button in the top-right corner to use OpenAI, OpenRouter's free model pool with your own key, local Ollama, or a custom Responses or Chat Completions endpoint. Voice transcription can use a separate endpoint. Remote services must allow requests from the app's origin.

The dock supports typed and spoken prompts, plus drag-and-drop for PDF, common images, and text files. Voice capture in browsers requires localhost or HTTPS. Attachment support depends on the selected model and service. API keys are used for the current session, and requests go directly to the configured services.

## Build the Apple Silicon macOS app and DMG

Run on macOS with Node.js and the Xcode Command Line Tools installed:

```sh
bash desktop/build-dmg.sh
```

Open the resulting DMG and drag GenUI Canvas into Applications. The build uses an ad hoc signature. Distribution through Gatekeeper requires Developer ID signing and notarization.

## License

Apache License 2.0. See [LICENSE](LICENSE).
