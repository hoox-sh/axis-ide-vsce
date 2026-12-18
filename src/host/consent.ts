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
 * First-run consent for sending a script to a remote engine.
 *
 * The hosted engine is the default (`axis.engine.mode: server`). The script
 * leaves the machine, so the first run against each host asks once. Consent is
 * stored per host in `globalState` (`CONSENT_HOST_KEY`) — not a setting, so a
 * workspace cannot pre-approve an upload.
 *
 * Pure: no VS Code imports, no I/O.
 */

/** `globalState` key holding the last consented remote host (host[:port]). */
export const CONSENT_HOST_KEY = 'axis.engine.consentHost';

export const CONSENT_RUN_LABEL = 'Send and run';
export const CONSENT_CHOOSE_LABEL = 'Choose engine';
export const CONSENT_CANCEL_LABEL = 'Cancel';

export type ConsentChoice = 'run' | 'choose' | 'cancel';

const LOOPBACK_CONSENT_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** `host[:port]` from hostedConsentHost → bare hostname. */
function isLoopbackConsentHost(host: string): boolean {
  const bare = host.startsWith('[')
    ? host.slice(0, host.indexOf(']') + 1)
    : (host.split(':')[0] ?? '');
  return LOOPBACK_CONSENT_HOSTS.has(bare.toLowerCase());
}

/** Host[:port] for a remote endpoint, or null when the URL is unusable. */
export function hostedConsentHost(endpoint: string): string | null {
  try {
    const url = new URL(String(endpoint ?? ''));
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.host.trim().toLowerCase();
    return host.length > 0 ? host : null;
  } catch {
    return null;
  }
}

/** True when a server-mode run targets a remote host the user has not consented to. */
export function hostedConsentNeeded(input: {
  engineId: string;
  endpoint: string;
  consentedHost?: string | null;
}): boolean {
  if (input.engineId !== 'server') return false;
  const host = hostedConsentHost(input.endpoint);
  if (!host) return false;
  // Loopback stays on this machine; no upload consent is needed.
  if (isLoopbackConsentHost(host)) return false;
  return String(input.consentedHost ?? '').trim().toLowerCase() !== host;
}

/** Map the modal result to a decision. Unknown / dismissed means cancel. */
export function consentChoiceFrom(value: unknown): ConsentChoice {
  if (value === CONSENT_RUN_LABEL) return 'run';
  if (value === CONSENT_CHOOSE_LABEL) return 'choose';
  return 'cancel';
}

/** Injected modal. The host passes `window.showWarningMessage`; tests stub it. */
export type ConsentPrompt = (
  message: string,
  detail: string,
  labels: readonly [string, string, string],
) => Promise<string | undefined>;

export interface HostedConsentResult {
  decision: ConsentChoice;
  /** Host the user approved (or the host that needs approval), when known. */
  host: string | null;
}

/**
 * Decide whether a server-mode run may proceed. Already-consented hosts and
 * non-server runs skip the prompt; a non-interactive caller cancels instead of
 * opening a modal. Never throws.
 */
export async function requestHostedConsent(input: {
  endpoint: string;
  consentedHost?: string | null;
  interactive: boolean;
  show: ConsentPrompt;
}): Promise<HostedConsentResult> {
  const host = hostedConsentHost(input.endpoint);
  if (
    !host ||
    !hostedConsentNeeded({
      engineId: 'server',
      endpoint: input.endpoint,
      consentedHost: input.consentedHost,
    })
  ) {
    return { decision: 'run', host };
  }
  if (!input.interactive) return { decision: 'cancel', host };
  let value: string | undefined;
  try {
    value = await input.show(
      `Send this script to ${host}?`,
      'AXIS IDE runs on the hosted PYNE engine by default. The script source leaves this machine. Choose another engine to keep it local.',
      [CONSENT_RUN_LABEL, CONSENT_CHOOSE_LABEL, CONSENT_CANCEL_LABEL],
    );
  } catch {
    return { decision: 'cancel', host };
  }
  return { decision: consentChoiceFrom(value), host };
}
