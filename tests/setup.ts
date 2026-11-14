import fc from 'fast-check';

// Every property test runs at least 100 generated cases (design.md "Property-based tests").
// A test may raise numRuns but must never lower it.
fc.configureGlobal({ numRuns: 100 });
