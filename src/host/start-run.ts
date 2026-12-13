// Copyright (C) 2026 jango_blockchained
//
// This file is part of AXIS IDE (hoox-sh.axis-ide).
//
// AXIS IDE is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, version 3 of the License only.
//
// AXIS IDE is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with AXIS IDE.  If not, see <https://www.gnu.org/licenses/>.
//
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Start screen: three ways a script can run, then the setup steps for the
 * one the user picks. No VS Code imports.
 *
 * The first document is rendered here. Every later view is sent as a JSON
 * snapshot ({@link startViewMessage}) and applied in place by the nonced
 * script, so the step list can announce progress without a document reload.
 */

import { axisIconSvg, startCardIcon } from './icons';
import { buildHtmlDoc, escapeHtml, nonce as sanitizeNonce } from './html';

export const START_COMMAND = 'axis.start';
export const START_SEEN_KEY = 'axis.start.seen';
/** Host → webview message that patches the open document in place. */
export const START_VIEW_MESSAGE = 'axis.start.view';
export const HOSTED_ENGINE_URL = 'https://pynescript.online';
/** Pick-screen control that permanently skips auto-open. */
export const START_DISMISS_LABEL = 'Skip for now';

export type StartCardId = 'hosted' | 'local' | 'editor';
export type StartPhase = 'pick' | 'run' | 'done' | 'error';
export type StartStepState = 'wait' | 'run' | 'ok' | 'bad' | 'skip';
/** Events that might try to persist `axis.start.seen`. */
export type StartSeenEvent = 'reveal' | 'done' | 'dismiss' | 'close' | 'error';

/** Persist seen only after a finished card or an explicit skip — never on reveal/close. */
export function shouldMarkStartSeen(event: StartSeenEvent): boolean {
  return event === 'done' || event === 'dismiss';
}

export type StartCard = {
  id: StartCardId;
  title: string;
  kicker: string;
  body: string;
  facts: readonly string[];
};

export type StartStep = {
  id: string;
  label: string;
  state: StartStepState;
  detail?: string;
};

export type StartView = {
  phase: StartPhase;
  card?: StartCardId;
  steps: readonly StartStep[];
  message?: string;
};

/** One step as the update script sees it: display strings, never HTML. */
export type StartStepView = {
  id: string;
  label: string;
  state: StartStepState;
  mark: string;
  detail: string;
};

/** JSON-safe snapshot of a view for the in-place update script. */
export type StartViewUpdate = {
  phase: StartPhase;
  heading: string;
  lead: string;
  message: string;
  steps: readonly StartStepView[];
  announce: string;
};

export const START_CARDS: readonly StartCard[] = [
  {
    id: 'hosted',
    title: 'Hosted',
    kicker: 'Nothing to install',
    body: 'The script runs on pynescript.online. AXIS sends the source there. No API key.',
    facts: ['Full PYNE runtime', 'Needs the network', 'Default'],
  },
  {
    id: 'local',
    title: 'This computer',
    kicker: 'One install',
    body: 'AXIS installs the PYNE engine in its own folder and runs it on this machine. The script is not sent to a server.',
    facts: ['Full PYNE runtime', 'Python 3.10–3.13', 'First setup can download Python'],
  },
  {
    id: 'editor',
    title: 'In the editor',
    kicker: 'No install',
    body: 'Pyodide runs a Pine subset inside the editor. The script stays here. Numba, sessions, and cron are not available.',
    facts: ['Nothing uploaded', 'Subset of Pine', 'Ships with AXIS'],
  },
];

const CARD_IDS = new Set<StartCardId>(['hosted', 'local', 'editor']);

export function isStartCard(value: string): value is StartCardId {
  return CARD_IDS.has(value as StartCardId);
}

export type StartMessage =
  | { type: 'choose'; id: StartCardId }
  | { type: 'back' }
  | { type: 'dismiss' }
  | { type: 'ready' }
  | { type: 'ignore' };

/**
 * What the start panel should do with one webview message. `ready` is the
 * document asking for the current view; it is not input, so busy keeps it.
 */
export function readStartMessage(message: unknown, busy: boolean): StartMessage {
  if (!message || typeof message !== 'object') return { type: 'ignore' };
  const kind = (message as { type?: unknown }).type;
  if (kind === 'ready') return { type: 'ready' };
  if (busy) return { type: 'ignore' };
  if (kind === 'back') return { type: 'back' };
  if (kind === 'dismiss') return { type: 'dismiss' };
  if (kind !== 'choose') return { type: 'ignore' };
  const id = (message as { id?: unknown }).id;
  if (typeof id !== 'string' || !isStartCard(id)) return { type: 'ignore' };
  return { type: 'choose', id };
}

export function startCard(id: StartCardId): StartCard {
  const card = START_CARDS.find((item) => item.id === id);
  if (!card) return START_CARDS[0];
  return card;
}

export function stepsFor(card: StartCardId): StartStep[] {
  switch (card) {
    case 'hosted':
      return [
        { id: 'save', label: 'Select the hosted engine', state: 'wait' },
        { id: 'pyne', label: 'Use the same host for the editor check', state: 'wait' },
        { id: 'reach', label: 'Check pynescript.online', state: 'wait' },
      ];
    case 'local':
      return [
        { id: 'python', label: 'Find Python 3.10–3.13', state: 'wait' },
        { id: 'runtime', label: 'Standalone Python, only if needed', state: 'wait' },
        { id: 'venv', label: 'Create the engine folder', state: 'wait' },
        { id: 'pip', label: 'Install the backend', state: 'wait' },
        { id: 'verify', label: 'Check the engine command', state: 'wait' },
        { id: 'save', label: 'Select the local engine', state: 'wait' },
      ];
    case 'editor':
      return [
        { id: 'save', label: 'Select the in-editor engine', state: 'wait' },
        { id: 'bundle', label: 'Check the Pyodide files', state: 'wait' },
      ];
  }
}

export function markStep(
  steps: readonly StartStep[],
  id: string,
  state: StartStepState,
  detail?: string,
): StartStep[] {
  let found = false;
  const next = steps.map((step) => {
    if (step.id !== id) return step;
    found = true;
    const copy: StartStep = { ...step, state };
    if (detail !== undefined) copy.detail = detail;
    else delete copy.detail;
    return copy;
  });
  return found ? next : [...steps];
}

/** Mark leftover waiting or running rows once the setup has finished. */
export function settleWaiting(steps: readonly StartStep[], state: 'ok' | 'skip'): StartStep[] {
  return steps.map((step) =>
    step.state === 'wait' || step.state === 'run' ? { ...step, state } : step,
  );
}

export function pickingView(): StartView {
  return { phase: 'pick', steps: [] };
}

export function runningView(card: StartCardId): StartView {
  return { phase: 'run', card, steps: stepsFor(card) };
}

function stepMark(state: StartStepState): string {
  switch (state) {
    case 'ok':
      return 'Done';
    case 'bad':
      return 'Failed';
    case 'run':
      return 'Working';
    case 'skip':
      return 'Skipped';
    default:
      return 'Waiting';
  }
}

function stepRowsHtml(steps: readonly StartStep[]): string {
  return steps
    .map((step) => {
      const detail = step.detail
        ? `<p class="detail">${escapeHtml(step.detail)}</p>`
        : '';
      return `<li data-state="${step.state}"><span class="mark">${stepMark(step.state)}</span><div><p class="label">${escapeHtml(step.label)}</p>${detail}</div></li>`;
    })
    .join('');
}

function cardsHtml(): string {
  return START_CARDS.map((card, index) => {
    // A <button> may only contain phrasing content; keep the facts as spans
    // with list roles instead of an invalid <ul> inside the button.
    const facts = card.facts
      .map((fact) => `<span class="fact" role="listitem">${escapeHtml(fact)}</span>`)
      .join('');
    const icon = axisIconSvg(startCardIcon(card.id), {
      size: 28,
      className: 'card__icon',
    });
    // Focus the first choice so the pick screen is keyboard-reachable without Tab.
    const autofocus = index === 0 ? ' autofocus' : '';
    return `<button type="button" class="card" data-choice="${card.id}"${autofocus}>
      ${icon}
      <span class="kicker">${escapeHtml(card.kicker)}</span>
      <span class="title">${escapeHtml(card.title)}</span>
      <span class="body">${escapeHtml(card.body)}</span>
      <span class="facts" role="list">${facts}</span>
    </button>`;
  }).join('');
}

/** Heading and lead for a view; shared by the first document and every update. */
function startHeadline(view: StartView): { heading: string; lead: string } {
  if (view.phase === 'pick') {
    return {
      heading: 'How should a script run?',
      lead: 'PYNE colors the script and checks it. This choice is only the engine that runs it. Pick one. Setup stays on this screen until it finishes.',
    };
  }
  const chosen = view.card ? startCard(view.card) : undefined;
  return { heading: chosen?.title ?? 'Setup', lead: chosen?.body ?? '' };
}

/**
 * One line for the polite live region. The banner is not itself live, so
 * pick/done/error announce their message; a running setup announces the step
 * that changed (a failure first, then the active step, then the last finish).
 */
export function startAnnouncement(view: StartView): string {
  if (view.phase === 'pick' || view.phase === 'done' || view.phase === 'error') {
    return view.message ?? '';
  }
  const failed = view.steps.find((step) => step.state === 'bad');
  if (failed) {
    return failed.detail ? `${failed.label}: failed. ${failed.detail}` : `${failed.label}: failed`;
  }
  const active = view.steps.find((step) => step.state === 'run');
  if (active) return `${active.label}: working`;
  const finished = [...view.steps]
    .reverse()
    .find((step) => step.state === 'ok' || step.state === 'skip');
  if (finished) return `${finished.label}: ${stepMark(finished.state).toLowerCase()}`;
  return '';
}

/** Snapshot for the in-place update script. Display strings only — no HTML. */
export function startViewUpdate(view: StartView): StartViewUpdate {
  const { heading, lead } = startHeadline(view);
  return {
    phase: view.phase,
    heading,
    lead,
    message: view.message ?? '',
    steps: view.steps.map((step) => ({
      id: step.id,
      label: step.label,
      state: step.state,
      mark: stepMark(step.state),
      detail: step.detail ?? '',
    })),
    announce: startAnnouncement(view),
  };
}

/** Host → webview envelope for one in-place update. */
export function startViewMessage(view: StartView): {
  type: typeof START_VIEW_MESSAGE;
  view: StartViewUpdate;
} {
  return { type: START_VIEW_MESSAGE, view: startViewUpdate(view) };
}

/**
 * Nonced runtime for the start document. It applies `axis.start.view` payloads
 * with textContent/replaceChildren only, keeps the existing card/back/dismiss
 * posts, and asks the host to replay the current view once the document is
 * live so an update sent during load cannot be lost.
 */
function startRuntimeScript(): string {
  return `    const vscode = acquireVsCodeApi();
    const heading = document.getElementById('start-heading');
    const lead = document.getElementById('start-lead');
    const banner = document.getElementById('start-banner');
    const pick = document.getElementById('start-pick');
    const run = document.getElementById('start-run');
    const steps = document.getElementById('start-steps');
    const live = document.getElementById('start-live');
    const firstCard = document.querySelector('[data-choice]');
    let phase = pick && !pick.hidden ? 'pick' : 'run';

    function setText(node, value) {
      if (node) node.textContent = typeof value === 'string' ? value : '';
    }

    function renderSteps(items) {
      if (!steps) return;
      const rows = [];
      for (const step of items || []) {
        const row = document.createElement('li');
        row.setAttribute('data-state', step.state);
        const mark = document.createElement('span');
        mark.className = 'mark';
        mark.textContent = step.mark;
        const cell = document.createElement('div');
        const label = document.createElement('p');
        label.className = 'label';
        label.textContent = step.label;
        cell.appendChild(label);
        if (step.detail) {
          const detail = document.createElement('p');
          detail.className = 'detail';
          detail.textContent = step.detail;
          cell.appendChild(detail);
        }
        row.appendChild(mark);
        row.appendChild(cell);
        rows.push(row);
      }
      steps.replaceChildren(...rows);
    }

    function apply(view) {
      if (!view) return;
      setText(heading, view.heading);
      setText(lead, view.lead);
      const message = typeof view.message === 'string' ? view.message : '';
      if (banner) {
        banner.setAttribute('data-phase', view.phase);
        banner.hidden = message === '';
        setText(banner, message);
      }
      const picking = view.phase === 'pick';
      if (pick) pick.hidden = !picking;
      if (run) run.hidden = picking;
      renderSteps(view.steps);
      const announcement = typeof view.announce === 'string' ? view.announce : '';
      if (live && live.textContent !== announcement) setText(live, announcement);
      if (picking && phase !== 'pick' && firstCard) firstCard.focus();
      if (!picking && phase === 'pick' && heading) heading.focus();
      phase = view.phase;
    }

    for (const button of document.querySelectorAll('[data-choice]')) {
      button.addEventListener('click', () => {
        vscode.postMessage({ type: 'choose', id: button.getAttribute('data-choice') });
      });
    }
    const back = document.querySelector('[data-back]');
    if (back) back.addEventListener('click', () => vscode.postMessage({ type: 'back' }));
    const dismiss = document.querySelector('[data-dismiss]');
    if (dismiss) dismiss.addEventListener('click', () => vscode.postMessage({ type: 'dismiss' }));
    window.addEventListener('message', (event) => {
      const data = event.data;
      if (data && data.type === 'axis.start.view') apply(data.view);
    });
    vscode.postMessage({ type: 'ready' });
`;
}

/**
 * Start-screen document. One static script posts the card id and applies
 * in-place updates. Snapshot text is escaped and never becomes a command.
 */
export function renderStartHtml(view: StartView, nonce: string): string {
  const safeNonce = sanitizeNonce(nonce);
  const csp = [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `script-src 'nonce-${safeNonce}'`,
    `style-src 'nonce-${safeNonce}'`,
    "img-src 'none'",
    "connect-src 'none'",
  ].join('; ');
  const { heading, lead } = startHeadline(view);
  const messageText = view.message ?? '';
  const picking = view.phase === 'pick';
  const body = `<p class="banner" id="start-banner" data-phase="${view.phase}"${messageText ? '' : ' hidden'}>${escapeHtml(messageText)}</p>
  <div id="start-pick"${picking ? '' : ' hidden'}>
    <div class="cards">${cardsHtml()}</div>
    <p class="dismiss-row"><button type="button" class="back" data-dismiss="1">${escapeHtml(START_DISMISS_LABEL)}</button></p>
  </div>
  <section id="start-run"${picking ? ' hidden' : ''} aria-label="Setup steps">
    <ol class="steps" id="start-steps">${stepRowsHtml(view.steps)}</ol>
    <button type="button" class="back" data-back="1">Choose a different way</button>
  </section>
  <p class="sr-only" id="start-live" role="status" aria-live="polite" aria-atomic="true"></p>`;
  const css = `  :root {
    color-scheme: light dark;
    --start-gap-xs: 4px;
    --start-gap: 8px;
    --start-gap-lg: 16px;
    --start-radius: 10px;
    --start-radius-ctl: 6px;
    --start-focus: var(--vscode-focusBorder, #8b9cff);
    --start-border: var(--vscode-widget-border, rgba(128, 128, 128, 0.7));
    --start-dim: var(--vscode-descriptionForeground, #9aa3b2);
    --start-link: var(--vscode-textLink-foreground, #8b9cff);
    --start-ok: var(--vscode-testing-iconPassed, #aad94c);
    --start-bad: var(--vscode-errorForeground, #f07178);
    --start-card-bg: var(--vscode-editorWidget-background, rgba(128, 128, 128, 0.08));
    --start-card-hover: var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.14));
    --start-btn-sec-bg: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.16));
    --start-btn-sec-hover: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.28));
    --start-label: 11px;
    --start-label-tracking: 0.06em;
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }
  body {
    margin: 0;
    padding: 28px 24px 40px;
    color: var(--vscode-foreground, #bfbdb6);
    background: var(--vscode-editor-background, #030304);
    font-family: var(--vscode-font-family, sans-serif);
    font-size: 14px;
    line-height: 1.45;
  }
  h1 {
    margin: 0 0 10px;
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.02em;
    line-height: 1.2;
    text-wrap: balance;
  }
  h1[tabindex="-1"]:focus { outline: 2px solid var(--start-focus); outline-offset: 2px; }
  .lead {
    margin: 0 0 24px;
    max-width: 68ch;
    color: var(--start-dim);
    line-height: 1.5;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
  }
  .card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    min-height: 200px;
    margin: 0;
    padding: 20px 20px 18px;
    text-align: left;
    border-radius: var(--start-radius);
    border: 1px solid var(--start-border);
    background: var(--start-card-bg);
    color: inherit;
    cursor: pointer;
    font: inherit;
    transition: background-color 120ms ease-out, border-color 120ms ease-out, transform 120ms ease-out, opacity 120ms ease-out;
  }
  .card:hover {
    border-color: var(--start-focus);
    background: var(--start-card-hover);
  }
  .card:active { transform: translateY(1px); opacity: 0.96; }
  .card:focus-visible {
    outline: 2px solid var(--start-focus);
    outline-offset: 3px;
  }
  .card__icon {
    display: block;
    width: 28px;
    height: 28px;
    color: var(--start-link);
    flex: 0 0 auto;
  }
  .kicker {
    font-size: var(--start-label);
    font-weight: 600;
    letter-spacing: var(--start-label-tracking);
    text-transform: uppercase;
    color: var(--start-link);
  }
  .title {
    font-size: 22px;
    font-weight: 650;
    letter-spacing: -0.02em;
    line-height: 1.2;
    text-wrap: balance;
  }
  .body { color: var(--start-dim); line-height: 1.45; }
  .card .facts {
    display: block;
    margin: auto 0 0;
    padding-left: 1.15em;
    color: var(--start-dim);
    line-height: 1.45;
  }
  .card .fact { display: list-item; }
  .steps {
    list-style: none;
    margin: 4px 0 20px;
    padding: 0;
    max-width: 640px;
    border: 1px solid var(--start-border);
    border-radius: var(--start-radius);
    overflow: hidden;
    background: color-mix(in oklch, var(--start-card-bg) 80%, transparent);
  }
  .steps li {
    display: flex;
    gap: 14px;
    align-items: flex-start;
    padding: 12px 14px;
    border-bottom: 1px solid var(--start-border);
  }
  .steps li:last-child { border-bottom: 0; }
  .steps:empty { display: none; }
  .mark {
    flex: 0 0 76px;
    margin-top: 1px;
    font-size: 12px;
    font-weight: 650;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  li[data-state="ok"] .mark { color: var(--start-ok); }
  li[data-state="bad"] .mark { color: var(--start-bad); }
  li[data-state="run"] .mark { color: var(--start-link); }
  li[data-state="skip"] .mark, li[data-state="wait"] .mark { color: var(--start-dim); }
  .label { margin: 0; font-weight: 550; }
  .detail { margin: 4px 0 0; color: var(--start-dim); line-height: 1.4; }
  .banner {
    margin: 0 0 16px;
    max-width: 640px;
    padding: 10px 12px;
    border-radius: var(--start-radius-ctl);
    border: 1px solid var(--start-border);
    font-weight: 600;
    line-height: 1.4;
  }
  .banner[data-phase="error"] {
    color: var(--start-bad);
    border-color: color-mix(in oklch, var(--start-bad) 45%, var(--start-border));
    background: color-mix(in oklch, var(--start-bad) 12%, transparent);
  }
  .banner[data-phase="done"] {
    color: var(--start-ok);
    border-color: color-mix(in oklch, var(--start-ok) 45%, var(--start-border));
    background: color-mix(in oklch, var(--start-ok) 12%, transparent);
  }
  .back {
    min-height: 32px;
    padding: 6px 12px;
    border-radius: var(--start-radius-ctl);
    border: 1px solid var(--start-border);
    background: var(--start-btn-sec-bg);
    color: inherit;
    cursor: pointer;
    font: inherit;
    font-weight: 500;
    transition: background-color 120ms ease-out, border-color 120ms ease-out, transform 120ms ease-out, opacity 120ms ease-out;
  }
  .back:hover { background: var(--start-btn-sec-hover); }
  .back:active { transform: translateY(0.5px); opacity: 0.92; }
  .back:focus-visible {
    outline: 2px solid var(--start-focus);
    outline-offset: 3px;
  }
  .dismiss-row { margin: 20px 0 0; }
  @media (max-width: 860px) {
    .cards { grid-template-columns: 1fr; }
    .card { min-height: 0; }
  }
  @media (forced-colors: active) {
    .card, .back, .banner, .steps { border-color: CanvasText; }
    .card:focus-visible, .back:focus-visible { outline-color: Highlight; }
  }
  @media (prefers-reduced-motion: reduce) {
    .card, .back { transition: none; }
    .card:active, .back:active { transform: none; }
  }
`;
  const bodyHtml = `  <h1 id="start-heading" tabindex="-1">${escapeHtml(heading)}</h1>
  <p class="lead" id="start-lead">${escapeHtml(lead)}</p>
  ${body}
  <script nonce="${safeNonce}">
${startRuntimeScript()}  </script>
`;
  return buildHtmlDoc({
    title: 'Choose how to run',
    csp,
    nonce: safeNonce,
    css,
    body: bodyHtml,
  });
}
