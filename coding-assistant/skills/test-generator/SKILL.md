---
name: test-generator
description: Writes and runs Laravel tests with Pest, including feature tests, unit tests, factories and datasets, in the style of the project's existing tests. Use when the user asks for tests, test coverage, a regression test for a bug, factories, or a safety net before a refactoring in a Laravel project.
argument-hint: "[class, route, feature or bug to test]"
---

# Test Generator (Laravel + Pest)

Write tests that would fail if the behaviour broke, fit in with the existing suite, and have been run.

## Step 1: Look at the project first

- **Framework:** check `composer.json` for `pestphp/pest`. If the project uses PHPUnit classes only, write PHPUnit tests in its style. Don't install Pest without asking.
- **How tests are run:** `composer.json` scripts, the CI config, and DDEV (`ddev artisan test`, `ddev exec vendor/bin/pest`).
- **Conventions:** read `tests/Pest.php`, `tests/TestCase.php` and two or three tests close to the target. Take over the folder layout, `it()` or `test()`, `describe` or flat files, helper functions, and how the database is reset. If `Pest.php` already applies `RefreshDatabase`, don't add it again.
- **Database:** see which one `phpunit.xml` or `.env.testing` configures. If it isn't clearly a test database, stop and ask, because `RefreshDatabase` wipes it.
- **Factories:** use the existing ones and their states. Create or extend one only when needed.

## Step 2: Decide what to test

Read the target code, its routes, Form Requests, policies, and the events, jobs and mails it triggers. Then list the behaviours worth a test:

- the normal case, with its visible result: response, database state, dispatched job
- every branch and every rule that belongs to this code
- who may **not** do it: guest, wrong role, another user's record
- limits: empty, zero, maximum, duplicate, exactly on the threshold
- for a bug: a test that reproduces it, before the fix

Don't test the framework, getters, or the same rule in three places. For a large target, show the list to the user before writing.

Use a feature test for anything that goes through HTTP, the database or the container. Use a unit test for logic without those.

## Step 3: Write

- One behaviour per test, and a name that states it: `it('rejects an expired coupon')`.
- Assert results, not internals. Prefer "the order is paid" to "method X was called".
- Assert exact values where they matter. `assertStatus(200)` alone proves little.
- Compute expected values by hand. Don't repeat the formula from the code.
- Fake what leaves the application: `Http::fake()` with `Http::preventStrayRequests()`, `Mail`, `Notification`, `Queue`, `Storage`. Don't mock the class under test or Eloquent models.
- With `Event::fake()`, name the events. A bare fake also silences the model events the code relies on.
- Freeze time (`$this->travelTo(...)`) when dates matter. Don't depend on random factory values: set every attribute the assertion uses.
- Use datasets with named cases for the same check with different input.

Patterns for Pest, factories, jobs, mails, uploads and policies are in [reference.md](reference.md). Complete files for a service class, authentication and a REST resource are in [examples.md](examples.md). Read them when you need a pattern; the project's own tests come first.

## Step 4: Run and check

1. Run the new tests, then the whole file or folder they belong to.
2. When a test fails, find out why. If the test is wrong, fix it. If the **code** is wrong, keep the test, report the bug and ask before changing application code. Never weaken an assertion to get a green run.
3. Make sure the important tests can fail: change the expected value or the code for a moment, see it turn red, and change it back.
4. Run the project's formatter on the files you touched.

If the tests can't be run, say so and why. Don't present them as passing.

## Report

Which files you added or changed, the command and its result, bugs found in the code, and behaviours you left untested on purpose.
