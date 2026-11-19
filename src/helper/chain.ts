// The Helper's provider chain (design.md "Helper", "Chain" and "Deadlines"; 7.3, 7.11, 7.14,
// 7.15). The router tries each provider in order. An error, an abort, or an answer that fails
// checkAnswer() moves it to the next one, and the Local_Fallback comes last in every chain.
// Every model call aborts at the request's deadline, FALLBACK_RESERVE_MS before the User's
// HELP_TIMEOUT_MS ends, so the Local_Fallback still answers in time. Before the on-device AI,
// the cloud provider stops ON_DEVICE_RESERVE_MS earlier still, so the on-device AI gets its turn.
// An AI answer that fails only on reading grade gets one rewrite within the same provider's time.
// This file picks the providers; runChain() and the deadlines are in run-chain.ts (task 23.4).
import type { ModelLocation, OnDeviceStatus } from '../shared/types.ts';
import { cloudProvider } from './cloud.ts';
import { localFallback } from './local-fallback.ts';
import { onDeviceProvider } from './on-device.ts';
import type { ModelProvider } from './provider.ts';

export { helpDeadline, providerDeadline, runChain, type ChainAnswer } from './run-chain.ts';

/**
 * The providers to try, in order (21.3). Gemini online comes first only when it is the chosen
 * Model_Location, a key is saved, and the request holds Share_Consent. The on-device AI follows
 * when the On_Device_Status is "ready", and the Local_Fallback always comes last.
 */
export function providerChain(location: ModelLocation, status: OnDeviceStatus, hasConsent: boolean, hasKey: boolean): ModelProvider[] {
  const cloud = location === 'cloud' && hasKey && hasConsent ? [cloudProvider] : [];
  const onDevice = status === 'ready' ? [onDeviceProvider] : [];
  return [...cloud, ...onDevice, localFallback];
}
