# College Event Management Web

This repository is currently a Vue 3 + TypeScript + Vite starter scaffold. Despite the repository name, the checked-in application is still the default Vite/Vue welcome screen; event-management workflows are not implemented yet.

## Current status

- **Implemented:** starter page and `HelloWorld` component from the Vue/Vite scaffold.
- **Not implemented:** event creation, registration, scheduling, user roles, persistence, or a backend API.
- No live deployment, screenshots, automated test script or license file is present in the repository.

## Technology

Vue 3 · TypeScript · Vite

## Project structure

```text
.
├── src/
│   ├── App.vue
│   ├── main.ts
│   ├── style.css
│   └── components/HelloWorld.vue
├── public/
├── package.json
└── vite.config.ts
```

## Prerequisites

- Node.js
- npm

## Run locally

```bash
git clone https://github.com/Niharika212006/college-event-management-web.git
cd college-event-management-web
npm install
npm run dev
```

Open the local URL printed by Vite.

## Build and preview

```bash
npm run build
npm run preview
```

The build script runs Vue/TypeScript project checks with `vue-tsc -b` before creating the Vite production build.

## Architecture

```mermaid
flowchart LR
    Entry[src/main.ts] --> App[src/App.vue]
    App --> Welcome[src/components/HelloWorld.vue]
    App --> Styles[src/style.css]
    Vite[Vite dev server and build] --> Entry
```

## Next step

Implement the event-management problem statement and user workflows before presenting this repository as a completed event platform. Add architecture, configuration and test instructions only when those parts exist.

## Maintainer

Repository maintained by [Niharika212006](https://github.com/Niharika212006).
