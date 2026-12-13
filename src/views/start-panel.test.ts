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

import { describe, expect, mock, test } from 'bun:test';
import { stepsFor } from '../host/start-run';

type Handler = (message: unknown) => void;

type Sent = {
  type: string;
  view: {
    phase: string;
    heading: string;
    message: string;
    announce: string;
    steps: unknown[];
  };
};

const created: {
  count: number;
  disposed: number;
  paints: number;
  handler?: Handler;
  html: string;
  messages: unknown[];
  delivered: boolean;
} = {
  count: 0,
  disposed: 0,
  paints: 0,
  html: '',
  messages: [],
  delivered: true,
};

mock.module('vscode', () => ({
  ViewColumn: { Active: -1 },
  window: {
    createWebviewPanel: () => {
      created.count += 1;
      return {
        reveal() {},
        onDidDispose: () => ({ dispose() {} }),
        dispose() {
          created.disposed += 1;
        },
        webview: {
          set html(value: string) {
            created.paints += 1;
            created.html = value;
          },
          get html() {
            return created.html;
          },
          postMessage(message: unknown) {
            created.messages.push(message);
            return Promise.resolve(created.delivered);
          },
          onDidReceiveMessage(handler: Handler) {
            created.handler = handler;
            return { dispose() {} };
          },
        },
      };
    },
  },
}));

const { registerStartPanel } = await import('./start-panel');

function lastSent(): Sent {
  return created.messages[created.messages.length - 1] as Sent;
}

function reset(): void {
  created.messages.length = 0;
  created.delivered = true;
}

describe('start panel messages', () => {
  test('drops input while a choice runs, then patches the open document in place', async () => {
    reset();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chosen: string[] = [];
    const panel = registerStartPanel(async (id, self) => {
      chosen.push(id);
      self.show({ phase: 'run', card: id, steps: stepsFor(id) });
      await gate;
      self.show({ phase: 'done', card: id, steps: stepsFor(id), message: 'Ready.' });
    });
    panel.reveal();
    const opened = created.count;
    const paints = created.paints;
    const sentAfterOpen = created.messages.length;

    created.handler?.({ type: 'choose', id: 'nope' });
    created.handler?.({ type: 'choose', id: 'hosted' });
    created.handler?.({ type: 'choose', id: 'local' });
    created.handler?.({ type: 'back' });
    expect(chosen).toEqual(['hosted']);
    expect(created.paints).toBe(paints);
    expect(created.messages.length).toBe(sentAfterOpen + 1);
    const started = lastSent();
    expect(started.type).toBe('axis.start.view');
    expect(started.view.phase).toBe('run');
    expect(started.view.heading).toBe('Hosted');

    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(created.paints).toBe(paints);
    const done = lastSent();
    expect(done.view.phase).toBe('done');
    expect(done.view.message).toBe('Ready.');
    expect(done.view.announce).toBe('Ready.');

    created.handler?.({ type: 'back' });
    const pick = lastSent();
    expect(pick.view.phase).toBe('pick');
    expect(pick.view.heading).toBe('How should a script run?');
    expect(pick.view.steps).toEqual([]);
    expect(created.paints).toBe(paints);
    expect(created.count).toBe(opened);

    const disposed = created.disposed;
    panel.dispose();
    panel.dispose();
    panel.reveal();
    expect(created.disposed).toBe(disposed + 1);
    expect(created.count).toBe(opened);
  });

  test('a ready message replays the current view without a repaint', () => {
    reset();
    const panel = registerStartPanel(async () => {});
    panel.reveal();
    const paints = created.paints;
    const sent = created.messages.length;
    created.handler?.({ type: 'ready' });
    expect(created.paints).toBe(paints);
    expect(created.messages.length).toBe(sent + 1);
    expect(lastSent().view.phase).toBe('pick');
    panel.dispose();
  });

  test('an undelivered update repaints the document with the current view', async () => {
    reset();
    const panel = registerStartPanel(async () => {});
    panel.reveal();
    const paints = created.paints;
    created.delivered = false;
    panel.show({
      phase: 'error',
      card: 'hosted',
      steps: stepsFor('hosted'),
      message: 'No network',
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(created.paints).toBe(paints + 1);
    expect(created.html).toContain('No network');
    panel.dispose();
  });

  test('dismiss calls onDismiss and closes the panel without choosing', () => {
    reset();
    let dismissed = 0;
    const panel = registerStartPanel(
      async () => {
        throw new Error('choose must not run');
      },
      () => {
        dismissed += 1;
      },
    );
    panel.reveal();
    const disposed = created.disposed;
    created.handler?.({ type: 'dismiss' });
    expect(dismissed).toBe(1);
    expect(created.disposed).toBe(disposed + 1);
    panel.dispose();
  });
});
