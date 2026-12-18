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

import { describe, expect, test } from 'bun:test';
import {
  CONSENT_CANCEL_LABEL,
  CONSENT_CHOOSE_LABEL,
  CONSENT_RUN_LABEL,
  CSV_CONSENT_CANCEL_LABEL,
  CSV_CONSENT_RUN_LABEL,
  consentChoiceFrom,
  externalCsvConsentPath,
  hostedConsentHost,
  hostedConsentNeeded,
  requestCsvConsent,
  requestHostedConsent,
} from './consent';

describe('hostedConsentHost', () => {
  test('returns host[:port] for http(s), lower-cased', () => {
    expect(hostedConsentHost('https://pynescript.online')).toBe('pynescript.online');
    expect(hostedConsentHost('https://PYNEscript.Online/run')).toBe('pynescript.online');
    expect(hostedConsentHost('http://localhost:8787')).toBe('localhost:8787');
  });

  test('rejects unusable or non-http endpoints', () => {
    expect(hostedConsentHost('')).toBeNull();
    expect(hostedConsentHost('not a url')).toBeNull();
    expect(hostedConsentHost('ftp://example.com')).toBeNull();
    expect(hostedConsentHost('file:///tmp/engine')).toBeNull();
  });
});

describe('hostedConsentNeeded', () => {
  test('only server mode needs consent', () => {
    expect(
      hostedConsentNeeded({ engineId: 'local', endpoint: 'https://pynescript.online' }),
    ).toBe(false);
    expect(
      hostedConsentNeeded({ engineId: 'pyodide', endpoint: 'https://pynescript.online' }),
    ).toBe(false);
    expect(
      hostedConsentNeeded({ engineId: 'server', endpoint: 'https://pynescript.online' }),
    ).toBe(true);
  });

  test('same host is consented; a different host asks again', () => {
    expect(
      hostedConsentNeeded({
        engineId: 'server',
        endpoint: 'https://pynescript.online/run',
        consentedHost: '  PYNESCRIPT.ONLINE ',
      }),
    ).toBe(false);
    expect(
      hostedConsentNeeded({
        engineId: 'server',
        endpoint: 'https://edge.example.com',
        consentedHost: 'pynescript.online',
      }),
    ).toBe(true);
  });

  test('invalid endpoints do not prompt (the endpoint check reports them)', () => {
    expect(
      hostedConsentNeeded({ engineId: 'server', endpoint: 'not a url', consentedHost: '' }),
    ).toBe(false);
  });

  test('loopback server endpoints stay local and do not prompt', () => {
    expect(
      hostedConsentNeeded({ engineId: 'server', endpoint: 'http://127.0.0.1:5002' }),
    ).toBe(false);
    expect(
      hostedConsentNeeded({ engineId: 'server', endpoint: 'http://localhost:8787' }),
    ).toBe(false);
    expect(
      hostedConsentNeeded({ engineId: 'server', endpoint: 'http://[::1]:5002' }),
    ).toBe(false);
  });
});

describe('consentChoiceFrom', () => {
  test('maps the three modal buttons; anything else cancels', () => {
    expect(consentChoiceFrom(CONSENT_RUN_LABEL)).toBe('run');
    expect(consentChoiceFrom(CONSENT_CHOOSE_LABEL)).toBe('choose');
    expect(consentChoiceFrom(CONSENT_CANCEL_LABEL)).toBe('cancel');
    expect(consentChoiceFrom(undefined)).toBe('cancel');
    expect(consentChoiceFrom('something else')).toBe('cancel');
  });
});

describe('requestHostedConsent', () => {
  const endpoint = 'https://pynescript.online';
  const showFor =
    (value: string | undefined): Parameters<typeof requestHostedConsent>[0]['show'] =>
    async () =>
      value;

  test('already-consented hosts and invalid endpoints skip the prompt', async () => {
    let called = false;
    const already = await requestHostedConsent({
      endpoint,
      consentedHost: 'pynescript.online',
      interactive: true,
      show: async () => {
        called = true;
        return undefined;
      },
    });
    expect(already).toEqual({ decision: 'run', host: 'pynescript.online' });
    expect(called).toBe(false);

    const invalid = await requestHostedConsent({
      endpoint: 'not a url',
      interactive: true,
      show: async () => {
        called = true;
        return undefined;
      },
    });
    expect(invalid).toEqual({ decision: 'run', host: null });
    expect(called).toBe(false);

    const local = await requestHostedConsent({
      endpoint: 'http://127.0.0.1:5002',
      interactive: true,
      show: async () => {
        called = true;
        return undefined;
      },
    });
    expect(local).toEqual({ decision: 'run', host: '127.0.0.1:5002' });
    expect(called).toBe(false);
  });

  test('non-interactive runs cancel without a modal', async () => {
    let called = false;
    const result = await requestHostedConsent({
      endpoint,
      interactive: false,
      show: async () => {
        called = true;
        return undefined;
      },
    });
    expect(result).toEqual({ decision: 'cancel', host: 'pynescript.online' });
    expect(called).toBe(false);
  });

  test('prompts once and maps the three choices', async () => {
    const prompts: Array<{ message: string; detail: string; labels: readonly string[] }> = [];
    const show: Parameters<typeof requestHostedConsent>[0]['show'] = async (
      message,
      detail,
      labels,
    ) => {
      prompts.push({ message, detail, labels });
      return CONSENT_RUN_LABEL;
    };
    const run = await requestHostedConsent({ endpoint, interactive: true, show });
    expect(run).toEqual({ decision: 'run', host: 'pynescript.online' });
    expect(prompts[0]?.message).toContain('pynescript.online');
    expect(prompts[0]?.detail).toContain('leaves this machine');
    expect(prompts[0]?.labels).toEqual([
      CONSENT_RUN_LABEL,
      CONSENT_CHOOSE_LABEL,
      CONSENT_CANCEL_LABEL,
    ]);

    expect(
      await requestHostedConsent({ endpoint, interactive: true, show: showFor(CONSENT_CHOOSE_LABEL) }),
    ).toEqual({ decision: 'choose', host: 'pynescript.online' });
    expect(
      await requestHostedConsent({ endpoint, interactive: true, show: showFor(undefined) }),
    ).toEqual({ decision: 'cancel', host: 'pynescript.online' });
  });

  test('a throwing prompt cancels', async () => {
    const result = await requestHostedConsent({
      endpoint,
      interactive: true,
      show: async () => {
        throw new Error('host closed');
      },
    });
    expect(result).toEqual({ decision: 'cancel', host: 'pynescript.online' });
  });
});

describe('external CSV consent', () => {
  test('only absolute/out-of-workspace CSV paths need approval', () => {
    expect(externalCsvConsentPath('', ['/ws'])).toBeNull();
    expect(externalCsvConsentPath('data/bars.csv', ['/ws'])).toBeNull();
    expect(externalCsvConsentPath('/ws/data/bars.csv', ['/ws'])).toBeNull();
    expect(externalCsvConsentPath('/tmp/secret.csv', ['/ws'])).toBe('/tmp/secret.csv');
    expect(externalCsvConsentPath('/tmp/secret.csv', [])).toBe('/tmp/secret.csv');
    expect(externalCsvConsentPath('../secret.csv', ['/ws'])).toBeNull();
  });

  test('approval is remembered per normalized path', async () => {
    let called = false;
    const approved = await requestCsvConsent({
      barsPath: '/tmp/secret.csv',
      roots: ['/ws'],
      consentedPaths: ['/tmp/secret.csv'],
      interactive: true,
      show: async () => {
        called = true;
        return undefined;
      },
    });
    expect(approved).toEqual({ decision: 'run', path: '/tmp/secret.csv' });
    expect(called).toBe(false);

    const relative = await requestCsvConsent({
      barsPath: 'data/bars.csv',
      roots: ['/ws'],
      interactive: true,
      show: async () => {
        called = true;
        return undefined;
      },
    });
    expect(relative).toEqual({ decision: 'run', path: null });
    expect(called).toBe(false);
  });

  test('non-interactive runs cancel without a modal; prompt maps approve/cancel/throw', async () => {
    let called = false;
    const skipped = await requestCsvConsent({
      barsPath: '/tmp/secret.csv',
      roots: ['/ws'],
      interactive: false,
      show: async () => {
        called = true;
        return undefined;
      },
    });
    expect(skipped).toEqual({ decision: 'cancel', path: '/tmp/secret.csv' });
    expect(called).toBe(false);

    const prompts: Array<readonly string[]> = [];
    const approved = await requestCsvConsent({
      barsPath: '/tmp/secret.csv',
      roots: ['/ws'],
      interactive: true,
      show: async (message, detail, labels) => {
        expect(message).toContain('outside the workspace');
        expect(detail).toContain('/tmp/secret.csv');
        prompts.push(labels);
        return CSV_CONSENT_RUN_LABEL;
      },
    });
    expect(approved).toEqual({ decision: 'run', path: '/tmp/secret.csv' });
    expect(prompts[0]).toEqual([CSV_CONSENT_RUN_LABEL, CSV_CONSENT_CANCEL_LABEL]);

    const cancelled = await requestCsvConsent({
      barsPath: '/tmp/secret.csv',
      roots: ['/ws'],
      interactive: true,
      show: async () => CSV_CONSENT_CANCEL_LABEL,
    });
    expect(cancelled.decision).toBe('cancel');

    const thrown = await requestCsvConsent({
      barsPath: '/tmp/secret.csv',
      roots: ['/ws'],
      interactive: true,
      show: async () => {
        throw new Error('closed');
      },
    });
    expect(thrown.decision).toBe('cancel');
  });
});
