// Test shim: the unit tests import describe/test/expect from "bun:test".
// Vitest provides the same API, so one runner (Vitest) runs them.
export { describe, test, it, expect, beforeEach, afterEach } from 'vitest'
