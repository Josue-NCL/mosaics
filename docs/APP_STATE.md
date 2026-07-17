# MOSAIC App State

Last updated: 2026-07-17

## Start Here

This file is the handoff contract for future chats and agents.

1. Work only in `/Users/jaguilar/ProjectsApp/Mosaics/mosaic-online` unless the user explicitly changes scope.
2. Run `git status --short --branch` before editing. Preserve all existing dirty-worktree changes.
3. Read `/Users/jaguilar/ProjectsApp/Mosaics/files/MOSAIC_Rules_v0.6_DIGITAL.md` before changing game logic. It is the authoritative rules source.
4. Do not deploy, push, commit, run a database migration, or mutate Supabase unless the user explicitly requests that operation.
5. Validate the existing behavior before changing a reported regression.

## Product

MOSAIC Online is a desktop-first multiplayer card game with private hands, room codes, bots for testing, drag/tap card placement, Actions, Reactions, Pattern scoring, conversion, audiovisual feedback, and reconnect/presence handling.

The product should feel like a physical premium game table, not a website or generic dashboard. Mobile is intentionally out of scope; the minimum supported table width is 900px.

## Source And Deployment State

- Active branch: `main`.
- Last committed source: `5d39f85` (`Upgrade Mosaic multiplayer table experience`).
- Public Sites URL: `https://mosaic-card-game.josueagux.chatgpt.site`.
- Sites project is configured by `.openai/hosting.json`; reuse it rather than creating another project.
- Supabase project ref: `noysxrigopprhngraces`. Do not use or modify another Supabase project for this app.
- Environment variable names are documented in `.env.example`. Never place secret values in this document or source control.

### Current Uncommitted Work

The checkout currently contains local, uncommitted, and undeployed title-screen work:

- `src/TitleScreen.tsx` and `src/TitleScreen.css`: title composition and interaction.
- `src/TitleScene.tsx`: Three.js title atmosphere and QA pixel signal.
- `public/assets/audio/sfx/title-awakening.mp3`: generated title sting.
- `src/App.tsx` and `src/audioDirector.ts`: entry state, title transition, audio preloading, and refresh-safe playback.

The title screen uses the current `symbol-art-*.webp` files, not the obsolete `medallion-*.webp` files. The five title symbols are deliberately large and fully visible. The visual entrance runs on page load; a click, Enter, or Space is still required before sound because browsers block unprompted audio. The post-click lobby transition is approximately 1.65 seconds.

Do not assume the public URL contains these title changes until a later explicit deployment is completed and this section is updated.

The checkout also contains local, uncommitted, and undeployed v0.6 digital-rules work:

- `/Users/jaguilar/ProjectsApp/Mosaics/files/MOSAIC_Rules_v0.6_DIGITAL.md`: authoritative rules contract; v0.5 and v0.4 remain archived.
- `src/game.ts` and `src/bot.ts`: persisted Classic/Duel modes, fixed two-player alternation, Duel ALLIANCE Ceasefire, Duel Friendly Trade, universal Pattern replacement, and preserved v0.5 SWAP/PROTECTED behavior.
- `src/App.tsx` and `src/App.css`: Duel explanation and card labels, Pattern replacement controls, persistent active/response indicators, and queued center-screen turn cinematics.
- `public/assets/ui/phase-*.webp`, `src/App.tsx`, and `src/App.css`: generated mosaic medallions and the accessible active/completed/upcoming phase timeline; local turns use cyan, observed turns use brass, and the 900–980px layout keeps all four icons with only the active label.
- `tests/game.test.ts`: Classic isolation, Duel rules, Pattern replacement, v0.5 rules, and legacy SWAP compatibility coverage.

Do not assume the public URL contains the v0.6 rules changes until a later explicit deployment is completed.

## Technology

- Vinext/Vite 8, React 19, and TypeScript.
- `@dnd-kit/core` for drag and drop.
- Three.js for table atmosphere and title effects.
- Howler for music and sound effects.
- Supabase Postgres, RPCs, Realtime, and Presence for shared rooms.
- Vitest for rules and audio-manifest tests.
- Oxlint for linting.
- OpenAI Sites for hosting.

## Architecture

- `src/game.ts`: authoritative deterministic game state, cards, phases, rules, normalization, Actions, Reactions, scoring, trades, and turn progression.
- `src/App.tsx`: application controller and game UI. It coordinates optimistic room mutations, dialogs, drag/tap placement, cinematics, notices, presence, and bots.
- `src/supabase.ts`: room persistence, optimistic revision conflicts, Realtime subscriptions, Presence, and local BroadcastChannel fallback.
- `src/bot.ts`: bot move planning and execution. Bots are a test/continuity feature, not the source of game rules.
- `src/audioDirector.ts`: centralized music/SFX loading, preferences, ducking, playback, and debug state.
- `src/TableAtmosphere.tsx`: persistent table WebGL atmosphere.
- `src/TitleScreen.tsx` and `src/TitleScene.tsx`: fresh-home title experience. Room invitation and reconnect URLs bypass it.
- `src/App.css`: main lobby, waiting room, table, cards, dialogs, overlays, and desktop layout styling.
- `tests/game.test.ts`: rules regression suite.
- `tests/audioDirector.test.ts`: audio manifest and adaptive-music tests.

## Multiplayer Data Contract

- The complete normalized `GameState` is stored as a room snapshot in `mosaic_rooms` with a numeric `revision`.
- Room creation and saves use `mosaic_create_room` and `mosaic_save_room` RPCs.
- Saves use optimistic concurrency. A stale revision raises `RoomConflictError` and the client refreshes instead of overwriting another move.
- Room state updates arrive through Supabase Realtime; online membership uses Supabase Presence.
- Without Supabase configuration, localStorage and BroadcastChannel provide a same-browser fallback.
- Persisted/legacy room state must pass through `normalizeGameState`; do not bypass normalization when adding fields.
- Hidden-hand privacy is enforced by the current trusted-client prototype. Server-authoritative anti-cheat is not implemented.
- Avoid schema changes unless a feature truly requires one. Prefer normalized optional state fields when compatibility allows it.

## Rules Guardrails

- Rules version `v0.6 DIGITAL` is authoritative. The v0.5, v0.4, and older JSON/rule files are archived reference material only.
- New two-player games use persisted Duel Rules; new three- and four-player games use Classic Rules. Legacy snapshots without a mode normalize to Classic.
- Duel turns strictly alternate while the original starter begins every round; Classic First Move Token rotation remains unchanged.
- Duel ALLIANCE creates a global Ceasefire through the end of its owner's next turn, draws 1 Action, is answerable by WAIT! or PROTECTED, and cannot be reversed or stacked.
- Duel Friendly Trade requires a two-Symbol conversion during the scoring player's own Ceasefire and consumes the successful ALLIANCE proof without discarding the converted Action.
- In every rules mode, a human may replace one active Pattern during Score by moving it to the deck bottom and drawing the top replacement; replacement ends the turn.
- Reaction priority is first valid response.
- `WAIT!` cancels Action cards, including a Reaction played in an Action chain where the rules permit it.
- `WILD SYMBOL` is held and consumed only when used for scoring.
- Alliance is a mutual offer/response trade. One player offers a card; the other chooses the returned card. Do not turn it into a unilateral card request.
- SWAP is actor-controlled but blind: the actor chooses their offered Symbol and a face-down position in the target's Symbol hand before Reactions. Do not reveal the target's Symbol identities.
- PROTECTED may block STEAL, SWAP, PEEK, or ALLIANCE. REVERSE is limited to STEAL and PEEK.
- A Saboteur proof is awarded only when the original player's `STEAL` resolves successfully. Cancelled, blocked, or REVERSE-redirected STEAL does not qualify.
- Balanced Set requires exactly five cards: one pair plus three other different Symbols.
- Interruption requires any two successful Reaction proofs.
- Friendly Trade requires an accepted Alliance trade followed by a Collection Pattern score during that same Alliance.
- When two players leave only one legal opponent, target that opponent automatically instead of opening a redundant player selector. Preserve card-specific follow-up choices.
- A game already in progress must not accept new seats. Reconnects reclaim existing identities.
- Pattern scoring must use `canScore`/`scorePattern`; do not duplicate scoring logic in UI code.

## Table And Card Interaction

- The full legal table surface is the natural destination for playable Actions, eligible Reactions, and Ready Patterns.
- Both drag/drop and tap/pick placement must remain available.
- Invalid or stale placements must show a notice and invalid sound without consuming the card.
- Ready Patterns score immediately when legally placed during the Score phase.
- Conversion remains explicit: choose two Symbols, then confirm conversion.
- Patterns live to the left of the Hand along the bottom player area.
- Hover inspectors must remain above and clear of the Hand/Pattern rails.
- Two-player Actions should skip redundant target-player dialogs.
- Every active-player change must produce the centered turn cinematic unless the user is reconnecting to a game already in progress. Persistent turn ownership must remain visible after the cinematic.
- Reaction-response emphasis must not imply that turn ownership changed.

## Visual And Asset Guardrails

- Preserve the dark engraved stone, brass, parchment, and five-color mosaic art direction.
- Use `/public/assets/mosaic-logo.webp`, `mosaic-card-back.png`, and `mosaic-table.png` as the main brand/table assets.
- Symbol cards and title elements use `public/assets/cards/symbol-art-{wave,leaf,moon,flame,sun}.webp`.
- Do not use `medallion-*.webp` for the live title or card symbols; those are obsolete visual assets.
- Symbol colors are fixed: Flame red, Sun yellow/gold, Wave blue, Moon purple, Leaf green.
- Action and Reaction cards should use their full baked illustration/title art when available. Do not replace finished art with generic icons.
- Preserve desktop readability and test at both `1440x900` and `1024x700`.

## Audio Guardrails

- Music and effects are managed by `audioDirector.ts`; do not create component-local audio players.
- Browsers require a user gesture before playback. Assets may preload before that gesture.
- The title cue is prioritized during initial preload and explicitly awaited, so rapid F5 refreshes still play it.
- Keep only one lobby/gameplay music instance active. Use director ducking for cinematics instead of starting overlapping tracks.
- Respect saved SFX/music enable and volume preferences.
- Audio files can be auditioned individually with the ElevenLabs `play_audio` tool or a normal macOS audio player.

## Validation Baseline

Run all of the following before reporting completion:

```bash
npm test
npm run lint
npm run build
git diff --check
```

Current expected baseline:

- 76 Vitest tests pass.
- Lint has one pre-existing Fast Refresh warning in `app/layout.tsx`; do not hide new warnings behind it.
- Production build succeeds. Vinext may report the existing large-client-chunk advisory.
- Browser console has no errors.
- For visual changes, inspect real browser screenshots at `1440x900` and `1024x700`.
- For Three.js changes, verify the canvas is visible, nonblank, correctly framed, and cleaned up on unmount.
- For multiplayer changes, test two browser participants or a human plus bot as appropriate.

## Safe Workflow For Future Chats

1. Read this file and the authoritative rules file.
2. Inspect `git status`, the current diff, and the relevant implementation/tests.
3. Reproduce the reported behavior before editing.
4. Make the smallest change consistent with existing architecture.
5. Preserve unrelated user work and assets.
6. Run the complete validation baseline and browser-test affected workflows.
7. State clearly whether changes are local, committed, pushed, or deployed.
8. Update this document when architecture, protected rules, integrations, deployment state, or major unfinished work changes.
