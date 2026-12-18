# Changelog — PerfX Studio

All notable changes, newest first. "Not released yet" lists changes in the current code that are not yet in a numbered release; within it, changes are grouped by area.

## Not released yet

### Portal

#### Signing: one Help topic, one guide, and Sign a JWT in Script Studio

- Help has a topic **Signing: JWT, DPoP and PKCE** that starts with "What do you have?" and five cases: a collection whose script signs a JWT (secret in the environment), a `.pem` / `.key` file instead of a secret, a recording with DPoP or PKCE, a recording where a page script built a JWT, a script written by hand. Each case is a numbered list; the downloadable guide (`/downloads/lre-guide`) opens with the same cases, and Capabilities and the Script Studio guide link to it.
- Script Studio: a JWT the page built (a `client_assertion` in a form field, the query string or a header, found by a new scan) can be **signed by the script**: in the correlation editor choose **Sign a JWT** (VuGen Web HTTP/HTML). The recorded claims and key id are filled in; give the key (a parameter, or a key file with an optional password attribute); the script signs it right before the first request that sends it, keeps it, and signs it again shortly before it expires (or on every call). Proved on the real VuGen engine against a strict local identity provider.
- The Download step names the signing guide when the script calls a signing helper.
- The downloadable signing guide is redesigned: case cards at the top, a contents list that follows the reading position, each case marked "Done for you" or "You write it", VuGen / DevWeb tags on the steps that differ, a "Check it worked" note on every case, a full Case 5 for scripts written by hand, copy buttons on the code, light and dark themes (follows the system, with a switch), and a layout that fits a phone. The Help topic has the same Case 5 steps and check.
- Help: on the Help home the sidebar lists only All topics (the cards are the list); "In this section" no longer sits over wide tables on wide screens.

#### Help: a map of every topic, Script Studio in seven pages

- Help opens on a map of its 16 topics (a card each: icon, one line, reading time), in three groups; "Continue reading" returns to the last guide, and "All topics" in the sidebar and the crumb above a guide return to the map. The decorative picture is gone.
- The Script Studio guide (6,000 words) is seven short pages with a list beside them and Back / Next: the workspace, record or open, requests, correlate, test data, download, names and servers. The long opening paragraphs became the four steps as cards, two boxes for the two top rows, and lists. Searching shows every page. No sentence was removed.
- The Correlate page of the Script Studio guide is nine short groups with lists (the table, add a value yourself, lists, the editor, values in the script and Test, more in step 2 …), and a page that has three or more headings lists them under its name in the list of pages. No word was removed.
- Quick Start: each of the six paths has a line saying who it is for and a button that opens its tool.
- Wording brought up to date: Filters are in the Requests panel, Undo covers test data, the JWT / DPoP / PKCE answers say Native signing is the default, What's New lists the recent changes.

#### Workload Modeller: a replayed VuGen script is no longer counted twice

- Fill from scripts reads the actions listed in the script's project file, and ignores the files VuGen generates when a script is replayed (`combined_*.c`, `pre_cci.c`). Before, a script zipped after a replay showed every transaction twice, so the TPS plan used the wrong count per iteration.
- It also reads the run logic (`default.usp`): an action that is not in the Run part is not counted, and a block set to repeat multiplies its actions. A block that runs its actions at random or by percentage is counted once, with a note on the script. Transactions in vuser_init and vuser_end are still listed, not counted (they run once per Vuser).

#### Settings are where they say they are

- Script Studio: the format and think time pop-up holds only those two. **Sign-in** stays in the step row; **JWT and DPoP signing** is in the step row too, shown only for a Web HTTP/HTML script that signs a token. A sign-in found in the recording is named on the Download summary line.
- Postman / Bruno and JMeter: **JWT and DPoP signing** is beside Think time, shown only for a script that signs, and is no longer a row of the Settings window (which now holds the log level and the four analysis switches).
- On a tablet-wide window the top bar wraps instead of cutting the Download button off.
- Test data: when every data file has one row, the note says so once and the repeated preview is not drawn. Download: the eye icon sits next to the file name. The Correlations tile and its warning no longer read as a contradiction ("2 more values ticked").
- Correlate: the one-line help text of the editor and Add manual is shorter; the previous / next arrows are hidden when there is one value.

#### Script Studio: quieter Test data, bar and Correlate list

- Test data: the three choices of each row (take value, update, file) are plain text while they are at their default, and show as controls when the row is hovered or focused (touch screens keep the controls). A note above the table says when every parameter has one row.
- Open another, Open in HAR Explorer and Workload Modeller are one grouped control beside Download.
- Correlate: a list of six values or fewer shows no search, type or confidence filter, and Clear selection appears only when two or more are ticked.

#### Script Studio: the Download step says each thing once

- Step 4 shows one Download and one Workload Modeller button (at the bottom). The bar's buttons stay on steps 1 to 3.
- The Script card is now one line (name, format, think time, run-time settings) with **Change settings**; the format switch at the bottom is gone (the settings pop-up has it).
- The Correlations count says how many values still wait ("8 added, 10 waiting"). The files table lists the file name and what it is for.

#### Script Studio: warnings before the download

- "Ready to download?" and step 4 now warn about requests in the script that failed (4xx / 5xx) when recorded, and a data file with only one row. The download is never blocked.
- On step 4 the warnings are at the top.

#### Script Studio: the values beside the correlation editor

- On a wide screen (1400 px and more) the editor lists the values on the left, in the order of the table, with what is ticked, skipped or in the script. A click opens one.

#### Script Studio: request views, data preview, sample recording

- Above the request list: **In the script / All / Left out** (was an eye button), and method and status filters. They change what is shown, never the script.
- Test data shows the first rows of each data file, and says when a file has one row only.
- **Try a sample recording** on the start page.
- Fixed: selecting a section of a JSON response in Add manual correlation did not make a list.

#### The button to the Workload Modeller is named after it

- **Plan the load** in Script Studio and the converters is now **Workload Modeller**.

#### Script Studio: clearer sign-in, values and test data

- **Sign-in** names what was detected; the choices are Kerberos, NTLM and No Windows sign-in. The scripts are unchanged.
- Test data: a password is hidden until **Show**.
- Correlation editor: the code is under the response, with **Copy**; Add manual correlation opens on the first request with values.
- The values table says where a value is read from, in plain words.

#### Script Studio: a calmer Correlate table, and Download always in sight

- Each value has **Review** (or **Open**) and a **⋯** menu with the other actions: Generate a UUID, Skip / Put back, Take out, List options (was Options). Names and values read as text; a name shows its box when pointed at or clicked.
- Step 4: the format choice and the Download button stay at the bottom of the window, however long the page is.

#### Help brought up to date

- Help covers access token reuse, Windows sign-in, the Download step and which signing choice uses lre-utils.dat.

#### No file names under the script name

- Postman / Bruno, JMeter and Script Studio no longer repeat the opened files under the script name. The converters list them under Files; JMeter still shows its thread groups and users; Script Studio still shows requests, transactions and sign-in (the file name is in the tooltip of that line).

#### Converters: the ZIP has the script's name

- Postman / Bruno and JMeter: Download ZIP now names the file after the script name shown in the title. Before, it was `loadrunner_script.zip` unless the name had been changed on the page.

### Script generation

#### Multi-script: every script that sends a token fetches it

- Postman / Bruno, one script for each folder: a folder that sends a token got by a token request in another folder now gets its own copy of that request, before the first request that needs it, and reuses the token as a single script does. Only a `client_credentials` request (else a `password` one) is copied, never one that needs a user sign-in first. The copied request is a transaction of that script, so the numbers of the requests after it move up by one. Before, those scripts sent an empty token.
- DevWeb: when a token is renewed, a new JWT is signed for the token request; the one already sent was sent again.
- Proof on both engines: `lrenative.js --multi`.
- JMeter, one script for each thread group: the same fix. A group that sends a token fetched in another group (a normal or a setUp group, shared by a variable) gets its own copy of the token request, with the variables, CSV columns and form values it needs. A token shared through a property (`props.put` / `${__P()}`) is not copied: the script starts with a warning and the answer lists it. Proof on both engines: `lrenative.js --jmxmulti`.

#### Signing guide: how the scripts work, three DPoP requests, a different token request

- New section "How the scripts work": the one function that asks for the token, what is kept and where, and that no `refresh_token` is used (renewal is a new token request); what the converter writes for you.
- The DPoP and JWT-and-DPoP scripts send three API requests (GET, POST with a body, GET with a query string), each with its own proof; what is made once per Vuser, once per token and before every request.
- New section "If your token request is different": another token address (a parameter / user argument), other field names in the answer, more fields, the secret, and a sketch for a `refresh_token` (not run on the engines).
- All six scripts: the settings (token address, client id, scope, key id, secret) are in one place (`vuser_init` in VuGen, the top of `main.js` in DevWeb) and the token address is no longer written into the request. Each step is numbered in the code and explained below it; "Where is expires_in set?" says the server sends it and the helper reads it; the code of `lre_token_needed` / `lre_token_save` is shown in the guide.
- Proof: `lrenative.js --guide` runs all scripts on both engines (21 runs, including the field-name and user-argument changes the guide describes) and checks that the code shown is the code in `lre_helpers.h`.

#### Signing guide: pick what you need, get one page

- The downloadable signing guide is rebuilt. With PerfX Studio: one short table. For a script written by hand: choose **JWT only**, **DPoP only** or **JWT and DPoP**, and **VuGen Web HTTP/HTML** or **DevWeb**; one page shows the files to add, the complete script, the values to change, how a new token is fetched and what to check when it is refused. Keys, functions, error lines and limits are in a folded Reference part.
- `jwt-helper.js` can be downloaded from the portal, as `dpop-helper.js` can.
- `lrenative.js --guide` takes all six scripts from the page and runs them on the real engines against the strict provider, with the token reused and with a new token every iteration.

#### Access token: reused until it expires, or a new JWT every iteration

- The converter page has an **Access token** choice next to Think time (shown when the script signs a JWT): **Reuse until it expires** (default, what real users do) and **New JWT every iteration** (admin testing). Only `every` is sent (`jwtMode`); the answer is otherwise as before.
- Reuse works for any collection with one `client_credentials` token request, wherever it sits: a registration first, a token request with a JWT of its own. VuGen (Native signing): `get_token()` in `globals.h`, called at the end of `vuser_init` and at the top of `Action` when the token request is the first request, else at its own place in `Action`; the token is fetched again 60 seconds before its `expires_in`. DevWeb: the token request, its JWT and its transaction run inside a check on the access token and its expiry.
- `expires_in` is read only from the token request's own answer; a registration or another request that sends a JWT no longer reads it. A JWT that another request sends is still kept for at most nine minutes.
- DevWeb: a request's own JWT is now really fresh (`getJwtToken(params, claimMap, true)` is neither taken from nor kept as the primary JWT), so no assertion is sent twice and the primary JWT's renewal time is not moved.
- The signing guide has **Ready-to-paste scripts** for a script written by hand: Scenario A (reuse the access token; complete globals.h, vuser_init.c, Action.c, and the registration-first and DPoP variants) and Scenario B (a new JWT every iteration; vuser_init.c, Action.c). The scripts are taken from the page and run on the real engine by `lrenative.js --guide`.
- The signing guide: Ready-to-paste scripts now come right after Set up (before the key and function reference), the function reference has one `get_token()` example (it points to Scenario A), and Case 1 is a short list of the two Access token choices. Scripts, Case 5 and the contents list follow the new order; `lrenative.js --guide` slices the scripts by section.
- The signing guide (Case 1) and the Help topic say what the two choices do and tell the client assertion JWT, the access token and the DPoP proof apart. Proof on the real engines: `lrenative.js --registration` (registration first; strict provider; VuGen with a new user and with the same user, and DevWeb).

#### VuGen converter: the access token is reused (first version)

- With Native signing, a collection whose first request fetches the token (`client_credentials` with the JWT, with or without DPoP, answered with `access_token`) writes that request once, as `get_token()` in `globals.h`. `vuser_init` and the top of `Action` call it; it sends the request only when the token is about to run out, so the script makes far fewer token requests than before.
- (Later widened, see the entry above: any position, DevWeb too.) Unchanged: Built-in signing, the token request alone, other grant types, more than one token request, a token saved under another name, and a token request using values that change between iterations.

#### lre_helpers.h: reuse the access token with two calls

- `lre_token_needed()` before the token request and `lre_token_save()` after it: the token is kept for each Vuser and fetched again shortly before `expires_in` runs out. For hand-written scripts (Native signing); also used by the converter (above). Guide: the downloadable signing guide.

#### Native signing: lre_helpers.h has every function

- A script with JWT, DPoP or PKCE and Native signing gets the complete `lre_helpers.h` (converters and Script Studio), so a call added by hand, such as `lre_key_file`, works. Before, the file held only the functions the generated script called. Built-in signing is unchanged.

### Developer tools

#### Click in the JSON to get the path; one script format at a time

- Path tester: a click on a name or value gives its path, value and extractor, and marks what was clicked. Inside a list: this one or all of the list; on a list of objects: choose the field. It starts empty.
- A path with `[*]` or `.*` saves every match (`SelectAll` for VuGen Web HTTP/HTML, a list for DevWeb); before, only the first.
- Request body, Path tester and XPath tester show one script format, chosen with a switch and remembered; one Copy code button.

#### JWT decoder, JSON formatter, XML formatter, URL encoder and Base64, inside the portal

- Five pages under one foldable menu group "Developer tools" (closed at first, remembered; with the menu folded to icons, one icon opens the list), with a strip on Home, quick search entries and a Help section. Everything is worked out in the browser: nothing pasted is sent or saved.
- JWT decoder: header, payload, issue and expiry times in local time, time left; the signature is shown and not checked.
- JSON formatter: Format and Minify (numbers and escapes stay as written), Path tester and Request body, with the code for both VuGen Web HTTP/HTML and DevWeb — Script Studio's own builders.
- XML formatter: Format, Minify and XPath tester (VuGen gets local-name() steps). URL encoder: Decode, Encode, Query table. Base64: Decode, Encode, URL-safe; a Basic sign-in header with the password hidden.
- A wrong kind of text is named, with a button to open the right tool with it.
- A separate module, `developer-tools/`, switched off or on in `developer-tools/config/dev-tools.json` (`{ "enabled": false }`): off, there is no trace of it in the portal and its address answers "Not found". No restart. A deployment must now copy this folder.

### Script generation

#### Certificate and key files with a JWT

- A certificate uploaded with a collection that signs a JWT is now used for mutual TLS (`web_set_certificate_ex`, DevWeb `setUserCertificate`) instead of `transport.pem`. Nothing uploaded: `transport.pem` as before.
- VuGen with Native signing: an uploaded signing key (a `.pem` / `.key` with "sign" in its name, or chosen as **Signing key (JWT)** in the Use as menu) signs the JWT through `lre_key_file`. Passwords come from the settings `signing_key_password` and `transport_key_password`.
- DevWeb: the signing key file signs the JWT too (`useSigningKeyFile` in `jwt-helper.js`; password: userArguments `signing_key_password`).

#### Signing functions for scripts written by hand

- `lre_key_file(key_param, file, password)` in `lre_helpers.h` reads a PEM signing key from a file, with or without a password, with Native signing. Up to four keys in one script; the key never goes into a parameter.
- Help > Capabilities offers the complete `lre_helpers.h` and a guide to every function.
- An encrypted key held in a parameter now fails with an error line instead of letting OpenSSL ask for the password on the console.

#### The primary JWT is renewed before it expires

- A JWT is signed again 30 seconds before its own `exp`, never later than nine minutes: a 300-second JWT every 270 seconds, a 600-second JWT every nine minutes as before. Before, a 300-second JWT was reused for nine minutes or longer and was refused by providers that check `exp`.
- `expires_in` in the token response now only brings the renewal earlier; it no longer pushes it later.
- VuGen (both signing choices) and DevWeb. Scripts generated before keep the old behaviour until generated again, and need the new `lre-utils.dat` / `lre_helpers.h`.

#### JWT, DPoP and PKCE signed with the OpenSSL library the product already has (the default for VuGen Web HTTP/HTML scripts)

- A new choice, **JWT and DPoP signing**: **Native** (the default, nothing to set) or Built-in (as before). In Script Studio it is in the script settings (Web HTTP/HTML format); on the Postman / Bruno and JMeter pages it is in Settings (VuGen Web HTTP/HTML only). A choice of Built-in is remembered like the other settings.
- **Native has no `lre-utils.dat`**: the file is not in the ZIP, not in the project file or the upload list, and `vuser_init` has no setup note; `lre_helpers.h` holds only the native code. When the OpenSSL library cannot be loaded, the script writes one clear error line (once per Vuser) and signs nothing, instead of switching to another path. Built-in still writes today's files, unchanged. The earlier variant with the built-in code as the fallback (`engine: 'auto'`, form field `lreEngine=auto`) is still available to the generators but is not offered on the pages.
- Automatic writes the same helpers (`lre_jwt`, `lre_dpop`, `lre_pkce`, the claims helpers) into `lre_helpers.h` so that they sign with the product's own OpenSSL library (`libcrypto-3.dll` in the VuGen / Load Generator bin folder), found when the Vuser starts. Nothing is installed or edited on any machine. The generated `Action`, `vuser_init`, `globals.h`, settings and project files do not change; only `lre_helpers.h` is longer (it also keeps the built-in code as the fallback).
- When the library cannot be used (not found, another version, a 64-bit script engine, or any failure while signing), the helper uses the built-in JavaScript path by itself, from then on for that Vuser, and the script still works. A missing library can write one error-level line in the log, once per Vuser.
- Measured on the real VuGen engine against a strict local identity provider: a JWT about 11 ms against about 860 ms, a DPoP proof about 2.4 ms against about 90 ms; a whole token-and-API iteration about 36 times faster. Every token and proof was verified; 20,000 iterations showed no slowdown and no memory growth.
- Behaviour that differs: with Automatic the DPoP key lives for the whole Vuser run (Built-in makes a new one every iteration because VuGen empties its JavaScript engine).
- Not covered yet: Linux load generators, cloud load generators, many Vusers as threads of one process, 64-bit script engines (those use the built-in path), password-protected keys.
- Proof: `tests/unit/lreNativeParts.test.js` (text and plumbing), and `regression-tests/tools/engines/lrenative.js` (real engine, a script written by the converter, a strict local provider `lreidp.js`, a run with the library made unloadable).

#### VuGen scripts: shorter vuser_init and helper file, nothing changed in what they do

- `vuser_init.c` reads each setting with one call of a small function (`read_setting("name");`) instead of a variable and two lines for each setting; the nine `char *attrib_...` globals are gone.
- The setup note about `lre-utils` is three lines (rename to .js, add it as an extra file) instead of fifteen, in the converter and in Script Studio.
- `Action` no longer starts with "Set in vuser_init: the SSL setting" when there is nothing else to point at (no server parameters and no headers every request sends); with them the note stays.
- `lre_jwt_expiry()` reads `_jwt_expires_in` itself in JavaScript: one scratch parameter (`_lre_exp_s`) and one line less.
- Proof: the converter's 20-request sample on the real VuGen engine, old against new — the same 40 requests, the settings read, a token with `expires_in` 1 re-signed in the next iteration and with 3600 reused, the 16 helper checks pass; `tests/unit/vugenCleanLayout.test.js`.

#### JMeter plans: the claims of a Groovy / Java JWT script are read

- The converter used to read claims only from a Postman / Bruno (JavaScript) script, plus one rigid Groovy style (typed local variables and `attributes.put`). A JSR223 script written with a builder chain got no claims at all: the JWT was written with made-up parameters (`{client_id}`, `{token_url}`, `{scope}`, `{signing_kid}`, `{private_key}`) and a scope claim nobody asked for. `src/analyzers/javaJwtClaims.js` now reads Nimbus (`JWTClaimsSet.Builder`, `JWSHeader.Builder`), Auth0 (`JWT.create().with…`), JJWT (old and new methods) and claims put into a map. A value is `vars.get / getObject`, `props.get / getProperty`, `ctx.getVariables().get`, a local variable set from one, a string or a Groovy string with `${…}`, or those joined with `+`; the audience may be text or text with parameters (any list of one); `.claim("name", x)` gives an extra claim (a parameter) or a fixed claim (text), a fixed `iss`, `sub` or `scope` is kept as a fixed claim; the key id, the header type, the lifetime (`new Date(System.currentTimeMillis() + …)`, `plusSeconds`, `plusMinutes`), the private key parameter and the variable the token goes into are read too. What cannot be read (a method of your own, several audiences, text with parameters in a claim other than `aud`) is reported in the conversion log and never guessed. The map is marked `exactClaims`, so a claim the script does not set is not added (no default scope, `sub` may differ from `iss`); the signature scheme is not read, the scripts sign with PS256.
- Only when the older steps found no claim: every script they read gives exactly what it gave before (all sample collections and plans compared file by file). On the real engines, with the sample plan's Groovy script: both protocols sign `iss` and `sub` from `CLIENT_ID`, `aud` built from `HOST`, `scope` from `SCOPE`, the fixed `tenant` claim, `kid` from `KID` and a 600-second life; every signature verifies. Tests: `javaJwtClaims.test.js` (16), `converterJwtExpiry.test.js`.

#### JMeter plans with a Groovy / Java JWT script: the token is stored under the name the request sends

- A JMeter plan whose JWT is made by a Groovy or Java script (no Postman-style claim map) wrote the token under a made-up name: VuGen signed into `{_jwt}` while the request body sent `{_jwt_token}` (an empty token), and DevWeb read the body's `jwt_token` from the user arguments (an argument nobody sets, with an "empty value" warning for it) while the token was kept in `load.global`. Now both generators name the primary JWT after the variable the script sets (`_primaryJwtVar`: the claim map's name, else the script's own, else the old default), and DevWeb finds the script's JWT variables before it classifies the variables (as VuGen already did), so the body reads `load.global.jwt_token`. On the real engines the JMeter plan's script now sends a signed assertion in every iteration that verifies, one token reused. Every sample collection and plan except this kind of plan gives the same files as before (compared one by one). Tests: `converterJwtExpiry.test.js`.

#### VuGen and DevWeb: the JWT is renewed by the token response's expires_in, else after nine minutes

- In the request that sends the primary JWT, the converter saves `$.expires_in` from the response (`NotFound=Warning`: a response without it is only a warning) and calls the new helper `lre_jwt_expiry()` after it. With a number in `_jwt_expires_in` the helper sets `_jwt_expires_at` to now plus that many seconds, never more than nine minutes (the JWT's own life, so a 3600-second token cannot keep an expired JWT); without one `_jwt_expires_at` stays as `lre-utils.js` set it (nine minutes after signing). `lre-utils.js` is unchanged; only that one request is touched. On the real VuGen engine (think time on, 3 iterations): `expires_in` 1 gives 3 different JWTs, 3600 and no `expires_in` give 1. Tests: `converterJwtExpiry.test.js`, `lreHelperParts.test.js` (the helper compiled and run: seconds, cap, none / empty / 0 / text / negative leave it alone); `mockproxy.js` answers a token request from `MOCK_TOKEN`.
- DevWeb does the same in the converter's script: the request that sends the primary JWT keeps its response body (`returnBody`), the script reads `expires_in` from the body text inside a try / catch (an extractor would log an error for every response without it, and `jsonBody` logs one for an answer that is not JSON) and sets `load.global.jwt_expires_at` to now plus it, at most nine minutes; without a usable value the nine minutes stay. On the real DevWeb engine (3 iterations, 1 s waits): `expires_in` 1 gives 3 different JWTs; 3600, none, and an answer that is not JSON give 1. Test: `converterJwtExpiry.test.js`.
- Which request: the one whose BODY holds the primary JWT (an assertion or client_assertion field), in both generators (`requestSendsPrimaryJwt`); a request that sends the JWT in a header or the address is a call to an API, and its answer says nothing about the JWT's life. Postman, Bruno and JMeter plans go through the same generators (a JMeter plan with a Groovy JWT pre-processor is a test fixture: `tests/fixtures/jwt-plan.jmx`). A collection with three token exchanges gets three. Script Studio has no JWT signing (it replays recorded traffic and correlates values, a recorded `client_assertion` is one of them), so it has nothing to renew.

#### VuGen: vuser_init no longer signs the JWT (unless a setup request needs it)

- The first JWT is now made by the first `lre_jwt` call in Action (signed once, then only after `_jwt_expires_at`, nine minutes after signing). `vuser_init.c` keeps the certificate setting and writes the helper call (and its log line) only for a script with setup requests (JMeter setUp), which run in `vuser_init` and may send the token. On the real VuGen engine, 3 iterations: one token signed, the same one sent three times, every signature verifies. Tests: a new test in `vugenJwtJwsRouting.test.js`; the tests that read the call in `vuser_init` now use a script with a setup request. Also: the random-string UTF-8 test no longer picks Latin-1 text that looks like UTF-8 bytes (which the library takes as bytes on purpose).

#### VuGen: globals.h stays small, the lre_ helpers are in their own file and only the ones a script calls

- globals.h (compiled once for each Vuser, in the same file as the actions) used to carry every lre_ helper and every random-value helper, about 12 KB, whether the script used them or not. Now the converters and Script Studio write `lre_helpers.h` only when the script calls an lre_ helper, holding just the helpers it calls and what they need (a JWT script: about 3.7 KB; no DPoP, PKCE or claims code), and globals.h only includes it once (include guard). The random-value helpers (`gen_uuid`, `gen_csrf_token`, `gen_hex64` and the generator under them) are written only when the script calls them. A script with no helper gets a 115-byte globals.h and no helper file. `lre_helpers.h` is listed in the `.usr` (`[ExtraFiles]`) and in `ScriptUploadMetadata.xml`, and is in Script Studio's ZIP.
- The logic of the helpers is unchanged. Shared builder: `lreUsed` / `lreHelpersFor` in `shared/vugen-codegen.js`. Tests: `lreHelperParts.test.js` (which helpers a text calls, what each file holds, every combination compiled alone with `-Wall -Wextra -Werror`, a JWT-only and a DPoP-only header that produce valid tokens, what globals.h holds). Checked on the real VuGen and DevWeb engines with the sample JWT collection from the converter page (the JWT verifies on the wire in every iteration) and with `lrehelpers.js` (16 of 16).

#### VuGen JWT: non-ASCII claim text is written once, as UTF-8 (BUG-193)

- An accent, Chinese text or an emoji in a JWT claim (or in the header `kid`) was written wrongly into every VuGen token: VuGen gives JavaScript the text of a parameter or a C string as one character for each byte, so UTF-8 text was encoded a second time ("ü" became "Ã¼"). `lre-utils.js` now keeps a string that is only bytes and well-formed UTF-8 as it is, and encodes any other string as UTF-8 (a surrogate pair as one 4-byte character, a lone surrogate as U+FFFD). ASCII tokens are unchanged. On the real VuGen engine the claim `"ü 😀 é"` and the `kid` `"kü"` now come out right (before: garbled). `lre-utils.js` is 67,523 bytes (the size guard is 70,000).
- Tests: `lreUtilsUtf8.test.js` (30 tests: against Node's UTF-8 for decoded text, byte text kept, malformed UTF-8 not kept, real tokens and `ath`); the C harness now gives parameter text one character for each byte, as the real engine does, and a helper test with accented and Chinese text fails with the old library; the real-engine check `lrehelpers.js` has a non-ASCII claim.

#### PKCE: the code verifier has 43 characters (BUG-192)

- The verifier was 32 characters, below the 43 to 128 that RFC 7636 asks for, in the VuGen library (`generatePkce()` in `lre-utils.js`) and in the DevWeb script Script Studio writes (`new Uint8Array(32)`). Both now make 43 characters from the unreserved set (`A-Z a-z 0-9 - . _ ~`); the challenge is still the base64url SHA-256 of the verifier. A server that checks the length no longer rejects the flow. Tests: the characterization test (43 characters, alphabet, challenge, 30 runs), a Script Studio test that runs the generated DevWeb block, and the real-engine check `lrehelpers.js` (the verifier sent has 43 characters and its challenge matches). Both mistakes put back (32) are caught.

#### lre_ helpers: clean-up and documentation (step C5)

- The converter's object-literal builder for JWT claims (`_buildJwtMapClaimsLiteral`) is removed: the helpers replaced it and nothing calls it. The old `generateDpopProof` call (after `lre_ensure(1)`) and the JavaScript `aud` step stay, for the two cases a helper cannot take (an argument with a backslash).
- Local guides updated to the helper calls: a new `LRE-HELPERS-GUIDE`, and the JWT, DPoP, PKCE, authentication and VuGen protocol guides (generated-code examples, key lifetime, setup). Last check on the real VuGen engine with the final code: the 16 helper checks and the four converter scenarios (requests, tokens, proofs identical to before the change).

#### Converter, VuGen: JWT and DPoP are written as helper calls (step C4)

- The converter (Postman, Bruno, JMeter into VuGen Web HTTP/HTML) writes the JWT and the DPoP proofs as helper calls instead of `web_js_run` blocks. The primary JWT is `lre_jwt("_jwt_token", "{client_id}", "{token_url}", "{scope}", "{signing_kid}", "{private_key}");` (standard claims) or `lre_claim_*` lines and `lre_jwt_claims("_jwt_token", "{signing_kid}", "{secret}");` (any claims: a JWS, literal claims, a concatenated `aud` written as `lre_claim_text("aud", "https://{iam-host}/as/token.oauth2")`), in `vuser_init` for the first token (so a setup request can send it) and at the top of `Action`. A JWT for one request is `lre_jwt_every_call` / `lre_jwt_claims_every_call`, signed on every call; a proof is `lre_dpop("_dpop_proof", "{base_url}/orders", "GET", "{access_token}");`. The blocks that loaded `lre-utils.js`, started the DPoP key, worked out the `aud` and set the expiry are gone: the helpers, written into `globals.h` when the script has a JWT or DPoP, do it. The renewal logic is the existing one (`_jwt_expires_at`, nine minutes, in `lre-utils.js`); nothing was added to it.
- Checked old against new on the real VuGen engine, four synthetic collections (a JWS with literal claims and a concatenated aud, DPoP, both together, a per-request JWT), two iterations each: the same requests (method, URL), the same header names, tokens with the same header and claims and valid signatures, the primary JWT the same in both iterations and the per-request one new each time, DPoP proofs all valid under a new key in each iteration. The converter harness over the Postman runs differs only in `Action.c`, `vuser_init.c`, `globals.h` of the scripts that have a JWT or DPoP, and in `default.cfg` for two cases below.
- Visible differences: (1) a parameter the JWT needs that the collection did not define (for example `signing_kid`) is now listed, empty, in `default.cfg` [CommandArguments], so it can be filled in; before, the script read it as `undefined` and wrote the text "undefined" into the token (a claim whose parameter is not set is left out, as before). (2) The aud text, the key id and the other arguments reach the helpers through `lr_eval_string`, which reads parameter names with a hyphen, a dot, a space, a colon, a slash or non-ASCII letters (all tried in the real engine). (3) Only an aud template with a backslash cannot go through a helper: it is still worked out in JavaScript first and read from `_jwt_aud`.
- Tests: `tests/unit/converterLreHelpers.test.js` runs four collections through the real converter and carries out the generated helper calls (helpers compiled with gcc, JavaScript on the real library, two iterations); the tests that asserted the old text (`vugenJwtJwsRouting`, `jwtAudPlaceholderNaming`, `vugenDpopHeaderClassification`, `vugenJwtInitEndToEnd`) assert the helper calls and run them. `tests/unit/helpers/lreCHarness.js` is the shared harness. Four deliberate mistakes in the generator were caught. The helpers gained `lre_jwt_every_call`, `lre_claim_literal` (a literal claim is never read as `{params}`) and leave out a `lre_claim_param` claim whose parameter is not set.

#### Script Studio, VuGen: DPoP and PKCE are written as one helper call each (step C3)

- Every DPoP proof is one line, `lre_dpop("_dpop_proof", "https://{Api_Server}/v1/accounts/{AccountId}/balance", "GET", "{AccessToken}");`, instead of a six-line `web_js_run` block that rebuilt the URL from parameter text; PKCE is `lre_pkce();`. The blocks that loaded `lre-utils.js` and started the DPoP key at the top of `Action` and in `vuser_init` (and the "DPoP Initialization" message) are gone: the helpers, written into `globals.h` when the script uses DPoP or PKCE, load the library when the iteration's engine lacks it and start the key, so the key is made once per iteration (or taken from `dpop_jwk`), exactly as before. The setup note at the top of `vuser_init.c` (rename the file, add it as an extra file) stays.
- Checked old against new: the golden harness (28 runs over 7 recordings) differs only in the VuGen files of the DPoP and PKCE recordings (`Action.c`, `vuser_init.c`, `globals.h`); every other file, DevWeb included, is identical. On the real VuGen engine, two iterations of both recordings send the same requests (method, URL, body, header names) before and after; the 6 DPoP proofs are valid (signature, method, URL, token hash) under a new key in each iteration; PKCE works.
- A proof argument with a backslash cannot be passed to a helper (VuGen drops it): that request keeps the old `web_js_run` call, after `lre_ensure(1);`. Tests: `studioScriptLayout` and `vugenClientCodegenDpopInit` now assert the helper calls (each change deliberate), a script without DPoP or PKCE has the same `globals.h` as before.

#### VuGen: lre-utils.js is smaller than before, and loads faster

- `lre-utils.js` / `lre-utils.dat`: 76,728 bytes before the speed-ups, 65,220 bytes now (63.0 KB against 73.8 KB when the line ends are not counted). 75 functions that no JWT, DPoP or PKCE flow ever runs are gone (printing and radix conversion, bit operations, prime tests, GCD, point decoding and encoding, curve queries, DER writing, the Barrett reduction, ...), together with the variables only they used. Every path a real script can take is kept: standard and claim JWTs, RSA keys of every form and size and public exponent, with and without the CRT factors, a saved or a generated DPoP key, the table and its fallback multiplication, PKCE, the batch proofs, and every error path. The 63-point table is written in base64 (86 characters a point instead of 128), 2.2 KB less. Behaviour is unchanged: the 94 characterization tests (and 1000 proofs and 200 JWTs with `LRE_STRESS=1`), the CRT, table and helper tests, and the real VuGen engine (3 iterations of the JWT and DPoP scripts, the 16 helper checks) all pass. The one visible difference: an RSA key with an even modulus (never a real key) now fails with the message "modPow: the modulus is even, so this is not a key".
- Loading the library in VuGen's engine took 10 to 20 ms per iteration before and takes 8 to 10 ms now; reading the table's first entries costs the same as before (about 10 to 15 ms, once per iteration, on the first DPoP use). `tests/unit/lreUtilsCharacterization.test.js` fails if the file grows past 70,000 bytes.

#### lre_ helper functions for JWT, DPoP and PKCE (step C1: written and tested, no generator uses them yet)

- `shared/vugen-codegen.js` holds the C text of the helpers (`LRE_HELPERS_C`) and the functions that write calls to them (`lreDpopCall`, `lreJwtCall`, `lreClaimsCalls`, `lrePkceCall`). `lre_dpop(out, url, method, token)`, `lre_jwt(out, client_id, aud, scope, kid, key)`, `lre_claim_text` / `lre_claim_param` / `lre_claim_number` with `lre_jwt_claims` and `lre_jwt_claims_every_call`, `lre_pkce()`: each loads `lre-utils.js` when this iteration's JavaScript engine does not have it, starts the DPoP key, and returns 0 or -1 with one message that never holds a key, token or proof. They call only names `lre-utils.js` already has, so old and new scripts work with the same library.
- No new setting or parameter: the primary JWT keeps the existing renewal (`_jwt_expires_at`, nine minutes); a speed test that signs every time saves `0` in `_jwt_expires_at` first.
- `tests/unit/lreHelpersC.test.js` (34 tests): the C text is compiled with gcc (`-Wall -Wextra -Werror`) and run with a stand-in for VuGen's C functions while Node runs every `web_js_run` on the real library in an engine that is emptied at each new iteration; tokens and proofs are verified with Node's crypto; the claim builder is compared with `JSON.stringify` for 200 random odd values; failure paths are exercised. Eight deliberate mistakes in the helpers were caught. Skipped when gcc is not installed. The generators are changed in the next steps (docs: `Docs/redesign/lre-helpers-design.md`).
- Step C2, `regression-tests/tools/engines/lrehelpers.js`: a script written from the helpers runs on the real VuGen engine (three iterations) and 16 checks are made on what it sent: every DPoP proof valid (signature, method, URL without query and fragment, token hash), a new key each iteration and one key inside an iteration as the scripts always did, every JWT verified, the primary JWT the same in every iteration (nine-minute rule) and a new one when `_jwt_expires_at` is 0, claims JWTs with a quote, `_typ`, `_expOffset` and a concatenated `aud`, PKCE challenge, and the failures (library missing, a key that is not a key: -1, one message, the script goes on). All 16 pass. The only log warnings are the ones scripts already give (`dpop_jwk` and `_jwt_expires_at` not found).

#### VuGen: a DPoP key and proof are made 7 to 10 times faster (fixed-base table)

- `lre-utils.js` / `lre-utils.dat`: every DPoP key and every ECDSA signature now multiplies the base point with a 63-point comb table (6 rows of 43 columns, projective points) instead of a generic multiplication that did a modular inversion at every step. In VuGen's own engine one proof or key took 650 to 940 ms before and 80 to 130 ms after (same-conditions comparison; the machine's speed varied between runs). The table is embedded as constants (about 8 KB), read entry by entry only when needed, so loading the library is not slower (11 to 12 ms per iteration against 12 to 19 ms). Any failure in the table path, or a scalar of more than 258 bits, uses the old multiplication. Keys, proofs, their headers and claims, and every generated script are unchanged.
- `scripts/lre-comb-table.js` makes the table with Node's own crypto and, with `--check`, proves that `lre-utils.js` holds exactly that table. `tests/unit/lreUtilsEcdsaTable.test.js` (38 tests): every one of the 63 points against Node's P-256, on the curve, the multiplication against Node for edge scalars (1, n - 1, powers of two, more than n, more than 258 bits) and 60 random ones, keys match their private key, proofs verify, the RFC 6979 known answer is unchanged, the fallback when the table cannot be read. Four deliberate mistakes in the code were caught.

#### VuGen: a PS256 JWT is signed about 3.6 times faster (CRT)

- `lre-utils.js` / `lre-utils.dat`: the RSA signature uses the private key's prime factors (the Chinese remainder theorem) when the key carries them and they agree with `n` and `d`, which a PKCS#1 or PKCS#8 key from any tool does. In VuGen's own engine a signature took 2.6 to 2.7 s before and 0.74 to 0.83 s after (same-conditions comparison: 6.2 to 6.8 s and 1.6 to 1.8 s on a busier machine). The result is checked (`s^e mod n` must give the message back); a key without usable factors, or any result that fails the check, signs the old way, so no wrong value is ever signed. The token, its header and claims, and every generated script are unchanged; the signature bytes are identical to the plain way for the same salt.
- `tests/unit/lreUtilsRsaCrt.test.js` (40 tests): the factors are read from every key form and size (2048, 3072, 4096, public exponent 17), the long exponent is never used when they exist, the signature equals the plain one byte for byte, eight kinds of damaged or missing factors fall back, a damaged value is caught after reading, edge messages (0, 1, n - 1). Four deliberate mistakes in the code were caught.

#### Characterization tests and a real-engine baseline for lre-utils (no behaviour change)

- `tests/unit/lreUtilsCharacterization.test.js` (94 tests): the library's public names and argument counts, the exact text of every JWT and DPoP header and payload, every signature checked with Node's own crypto (PS256 with eleven key encodings and key sizes, ES256 proofs, a saved key), known-answer vectors (SHA-256, HMAC-SHA-256, ECDSA RFC 6979), the state kept between iterations when VuGen empties its engine, and bad input of every kind. Behaviour that is wrong or surprising today is pinned and marked KNOWN LIMITATION (BUG-192, BUG-193). `LRE_UTILS_PATH` runs the same tests against another copy of the library; `LRE_STRESS=1` runs 1000 proofs. Eight deliberate changes to the library were each caught by it.
- `regression-tests/tools/engines/lrebaseline.js`: one JWT script and one DPoP script on the real VuGen engine with a chosen copy of the library; every client assertion and DPoP proof found on the wire is verified, and the report says whether the assertion is reused between iterations and whether each iteration gets a new DPoP key.

#### A quote or backslash in a JSON path is escaped (BUG-190)

- A JSON key holding a quote or backslash gave a path that was written unescaped into `web_reg_save_param_json` and `JsonPathExtractor`: the script did not compile. Ordinary paths are written as before.

### Workload Modeller

#### Details tables: headings of number columns sit over their numbers

- In Details (LRE setup, Per script, Load generators) the headings of number columns were on the left while the numbers were on the right, which on a wide screen looked like values in the wrong columns. Headings and values now line up.

#### Four steps, one task each; 15 scripts in one table

- The page works in four steps, as Script Studio: The test · Scripts · Load generators · Result, with Back and Next. Before, everything was on one page about 3,000 px long with the results in a column beside it.
- The title row shows the plan in one line — Vusers, TPS, load generators, test length and whether something needs input; a click opens Result. It replaces the folded results strip.
- With no scripts yet the page opens on the start: drop your scripts, Load an example, or Set up the test first. Scripts added there open The test first, then Next: Scripts.
- Scripts: one toolbar — Find, the filter, Cards / Table, Add scripts and More. More holds Overwrite all scripts, Paste from Excel, Fill in with Excel, Defaults for every script, What each box means, Add a script by hand and Clear all scripts; each opens its own pop-up.
- A table row's full card opens in a pop-up (every field, the plan line and its fixes, previous / next) instead of under the row. The table has the whole width of the step.
- Load generators shows the machines the plan needs beside the pools. Result, Checks and Details are full width, one under the other; the tiles in even rows.
- The test: About this test across the full width under the test types, the fields under it.
- Result: the chart, its phase bar and legend in one box, so the phases stay under the time axis at any width; on a wide screen the phase table beside the chart.
- Scripts: the import note is one line, the scripts read (and their notes) one click away; with room to spare the name and target boxes are wider (no sideways scroll from 1280 to 3840 wide).
- Load generators: the explanation folded under one line; a pool's three groups side by side on a wide screen.
- Folding: where a step has more than one section (Result, Checks, Details; The test and Fine tuning in Detailed) each can be folded to its one-line summary, remembered as before. A section alone on its step (Scripts, Load generators, The test in Simple) has nothing to fold. The columns to hide are gone with the columns.
- Nothing is removed: every field, button and window is on a step; the plan, the LRE settings and the Excel workbook are unchanged (proved action by action against the previous page).

#### The scripts table shows its scripts again; nothing empty under Result

- Table view showed the headings but no script — also after Plan the load from Script Studio or a converter (BUG-181). The test-type cards had been given the table's class name.
- Table view wider than its column (results beside it, about 1920–2560 px): the results fold to their strip on the right by themselves, with a message, so the whole table fits — not remembered; opened again they stay open; back to Cards they open again (owner's choice).
- On a laptop (1366–1536 px) the table is compact: headings on two lines, narrower name and lists, a pacing's own boxes under its list, and "Think time at replay" in each row's full card — nothing behind a sideways scroll, every choice readable (owner's choice). Wide screens unchanged.
- The notes "Before you fill in a script" remember only the user's own fold (a click or Enter on their title): a fold made by the page was sometimes saved as the user's choice, and the notes then never folded by themselves again (BUG-187).
- Before the plan is complete, Result no longer shows an empty "Details" line and an empty bar (BUG-182); a field that still needs a value shows the keyboard focus (BUG-183); the sizing boxes per protocol have names (BUG-184).
- Checks: the design review now checks that every table is laid out as a table, and has screens for Table view and for scripts sent from Script Studio and Postman / Bruno; the Workload walk-through checks the table after Plan the load.

#### Spike levels of your own; script cards say what a field means once

- Spike: **Normal load** and **Burst to** (% of the target; team settings `testTypes.spike`, 50% → 200% as before). A burst that is not above normal load is said and not used. The notes and the drawing follow the levels.
- Script cards: what a field means (Think time — total per iteration, Target TPS …) is said in the first open card only, and in another card while its field has the focus; what is about the script itself (its transactions, its kind, a value it needs) shows in every card.

#### The test types explained; a stress test held at 150% for 2 hours; a calmer page

- Each test type is a card with a drawing of its load over time. **About this test** under the cards says what the chosen test is, why teams run it, how much load, how long, what to look at and when (common practice, with the team's own figures); **Hide** folds it to one line, remembered.
- Stress starts at the team standard: **150% of the target held for 2 hours** (one start, one hold, one stop). **How the load rises** switches to the steps 50% → 150% as before. The level and the hold can be typed; the tiles and the summary give the TPS at 100% and at the held level. The team settings file has the figures (`testTypes`: load and soak full-load minutes, the stress level, hold or steps), checked like the others.
- The fields of the chosen test show in Simple view: the stress level and hold, the capacity steps, the spike's normal-load hold. Full-load duration shows only where it is used. A hold typed for one test type is no longer carried over to the next.
- While you work on a plan the band at the top makes room and the notes at the top of Scripts fold (unless you opened them); Start over brings them back. On a wide screen the results stay in view while the inputs scroll. Load an example opens its first script only.
- Regression tools: `regression-tests/tools/workload/` — `serve.js` (the page from any version), `behave.js` (old page against new, 394 behaviours: plan, summary, tiles, checks, phases, LRE settings, every Excel sheet, filled scripts, table, undo), `walk.js` (53 checks of the test types, the spike levels, the card help and the layout).

#### A HAR recording: transactions from its bookmarks, response time from its requests

- A HAR recording's transactions are its START / END bookmarks, as Script Studio and the HAR Explorer read them (before: its pages, named by their address, and the bookmark requests counted as API calls). Response time per transaction = the time its requests ran; a quiet gap over 1.5 s — the user reading, or pressing END — is think time. A sample recording: 13 transactions instead of 14 pages, 0.18 s response instead of 25 s, 419 s of pauses instead of 81 s, 161 requests instead of 187 (BUG-153).

#### Every transaction of a script in one window

- Transactions per iteration shows how many the script has and **see them all**: a window with every transaction of one iteration in order (repeats counted; a HAR recording's steps with their requests and their time in the recording), the ones not counted (vuser_init, vuser_end, transactions holding others) and **Copy names** (one per line, for Excel). It closes with Esc, Close or a click outside.
- A HAR recording kept only its first 12 step names; now all of them. Long names (addresses) no longer run out of their box into the next field.

#### Clearer results and inputs

- Result tiles in words first, abbreviation after: **Transactions per second (TPS)**, **Transactions per hour (TPH)**, **Iterations per hour** (all Vusers and per Vuser) — at full load — **One iteration takes** (response + think time, and whether it fits in the pacing), **Total test duration**, **Full load (steady state)**, **Total iterations (whole test)** (about how many per Vuser), **Total transactions (whole test)**, **Requests per second (hits)**; "How to read these numbers" under the tiles, worked out with the plan's own figures. The summary uses the same names.
- An iteration longer than its pacing: the TPS, TPH, iterations, totals and chart now show what LRE will really reach (amber tiles), not what the pacing asks for (the tiles said 2 TPS while Checks said 1.43).
- Scripts: notes at the top ("Before you fill in a script — what each box means") with the formulas and a worked example; the boxes say "Think time — total per iteration", "Response time — per transaction", "Transactions per iteration".
- "Not possible" now says why and what to change, in the script card: the iteration time in figures against the pacing, the TPS LRE will really reach, and the ways out — a pacing that fits (with room for slower responses), the Vusers that keep the TPS, or the response time that would fit — with a button for the first two (Undo takes it back). The summary opens with the same one-line reason.
- "Think time in LRE" (LRE's Think Time setting) says what it does with the think time above and is greyed out when there is none; "Limit each think time to" shows in the Detailed view only (or when a script sets a limit) — leave it empty unless LRE's "Limit think time to" is ticked.
- Multiply / Random think time show what LRE will really wait, as you type: "a factor, not seconds: 27 s × 3 = 81 s think per iteration", "27 s becomes 13.5 s – 40.5 s, about 27 s on average" — so a factor is never mistaken for seconds.

#### Test length closer to LRE; clearer think-time fields

- The last iterations finish within one slow iteration after the last stop, not one pacing: a Vuser waiting for its next pacing slot leaves at once (an LRE run with a 360 s pacing ended 3 s after its stop ramp). One pacing only when no response time is known.
- Script card: "Fixed waits" shows when the script has some (Detailed view: always); "How many think times" moved next to "Limit each think time to" and shows only while a limit is set.

#### Your own ramp, as in LRE

- "Ramp-up and ramp-down" in the test: the tool chooses (as before), or **My own, as in LRE** — Start [n] Vusers every [s] s and Stop [n] Vusers every [s] s, as typed in LRE. Used for every start and stop (a spike's jump stays the tool's), shown in the LRE settings; a check says when it is faster than the start rate. To compare a plan with an LRE test that already exists.

#### Think time as LRE replays it (BUG-149)

- Fill from scripts reads think time written with a constant (`load.sleep(thinktime)` with `const thinktime = 3`, `#define`, a C variable); a value it cannot work out (a parameter, a calculation) is counted and named in the import list.
- Fixed waits (`sleep(ms)` in VuGen C, `load.sleep` in DevWeb) are no longer think time: their own field on the card ("Fixed waits"), always waited in full — LRE's think-time settings never change them.
- "Limit each think time to" on the card — LRE's "Limit think time to N seconds", read from rts.yml or default.cfg — cuts each think time, after the replay setting; "Think times" (how many per iteration) makes it exact. The LRE settings text names the limit.

#### New tool

- **Workload Modeller** (sidebar group "Plan"): give each script its target — TPS, transactions per hour, Vusers, a share of the total TPS or iterations — and get the Vusers, pacing, ramp-up and ramp-down, load generators and iterations, the LRE settings to type in and an Excel workbook, with checks that say what cannot work and how it is worked out.
- Fill from scripts: script ZIPs (Web HTTP/HTML, DevWeb; several scripts per ZIP) and HAR files. Transactions in `vuser_init` / `vuser_end` (`load.initialize` / `load.finalize`) run once per Vuser and are listed, not counted; transactions inside other transactions are listed; loops are counted once.
- Many scripts: Cards or Table (one line per script, keys and paste like a spreadsheet), Find and status filter, Overwrite all scripts, Defaults for every script, Paste from Excel (a name that fits more than one script changes none), an Excel sheet to fill in and drop back.
- Runs in the browser like the Results Analyser: nothing is uploaded or stored on the server; the Excel library loads only when Excel is first used. Its own module, `workload-modeller/` (engine, script reader, page, Jest tests, docs).
- Load generators by machine type: on-premise Windows server (8 cores, 32 GB), AWS c6a.4xlarge Linux or Windows (16 vCPU, 32 GB), or another machine (enter its size). Choosing a type fills its size; changing a size makes it "Another machine".
- Every formula on the page (How it is worked out → All the formulas, with the page's own settings) and in the user guide, `workload-modeller/docs/USER-GUIDE.md`, with a worked example.
- Which script runs on which load generator: LG1, LG2 … with each script's Vusers per machine (a script that needs several machines gets its own, its Vusers split evenly; the others share the least-busy machine with room; TruClient on machines of its own; spares empty). The load-generator count is the machines this uses — one more than the plain total when whole scripts do not pack, and Checks says which script to split.
- Pacing chosen by the tool is in whole seconds (308 s, not 308.7 s) whenever that keeps the TPS at most 1% above the target; a short pacing, where one second is a big step, stays at 0.1 s. The TPS never falls below the target.
- Basic schedule by group: the scripts share the start rate (2 new Vusers per second in all by default, and the stop rate likewise); before, each script could start 2 per second, so 20 scripts started up to 40 per second together.
- Fill in with Excel: the scripts sheet asks only for what the requirements (NFRs) give — the test duration once, above the table, then per script the same facts a script ZIP gives — name, script type (protocol), transactions and think time per iteration — plus the response time (expected or a measured average) and ONE target: transactions per hour, TPS or Vusers (a rate with Vusers = those Vusers reaching that rate). 8 columns instead of 23; pacing and load generators are worked out by the tool or read from the script ZIP; empty rows are truly empty; a column's hint shows when a cell is clicked; an empty cell never overwrites the page; older sheets are still read.
- LRE setup and Excel as LRE 26.3 asks for them: by group, every group is "Start Group: Immediately" and all ramp over the same length (a quicker script starts its Vusers more slowly), so every script reaches full load together and, with any small difference added to its Duration, stops together — no "Start after" to type. Times in HH:MM:SS; columns named after LRE's fields (Start (ramp-up), Duration (steady state), Stop (ramp-down)); rows show the script name only (a script split over machines has two rows with its name); the LG column shows names only (LG1, LG2).
- Team settings file (config/workload-settings.json): machine types with their Vusers per machine, the load-generator limits, schedule defaults and protocol assumptions — edit on the server, every user gets them on the next page load; wrong values keep the built-in ones and are named on the page.
- Download Excel is one sheet, "LRE scenario": the test in a few lines, then one row per LRE group (Vusers, % of Vusers, response time, think time, pacing, load generators, start, ramp-up, steady state, ramp-down, expected iterations and TPS) and a total. The load generators column names the machines only (the Vusers column gives the count), on the page too. The calculation detail stays on the page.
- Load generators: "Fill each machine" (the default) fills every machine — a script that does not fit whole runs as two groups in LRE (name_1, name_2), each with its load generators and its own ramp in LRE setup, the copy text and Excel. A 4-script, 553-Vuser plan needs 3 machines instead of 5 (6 → 4 with the extra one). "One group per script" keeps the old layout and now warns when it costs machines.
- Load generators by the team rule: each machine type carries Vusers per machine for a script of web pages and for one of API calls (on-premise 100 / 250, AWS c6a.4xlarge 200 / 500, editable). The tool reads each script's pages and API calls (Web HTTP/HTML, DevWeb and HAR), or you set the kind on the script card; Vusers per machine is the smallest of the rule, CPU and memory, and Checks say which decided. Extra machines replace idle spares and carry Vusers. A script's own Vusers per machine (from a past run) replaces the rule. Scripts sheet: "Kind of script" and "Vusers per machine" columns.
- Look (pilot for the whole portal): purple brand colour, every section a box with a solid border and a tinted header bar, filled column bars (Inputs, Results), the current tab and the chosen option filled, table headers filled and every other row tinted. Both themes, contrast checked. The other tools follow after review.
- Fixed: ramp-ups and ramp-downs no longer start or stop many Vusers at once; the ramp-down is never shorter than the stop rate allows (BUG-135). Messages offer Undo only after a change (BUG-136).
- Buttons: Copy LRE settings and Download Excel at the top of the page, always in view (no longer in the Result card); the scripts sheet is "Fill in with Excel"; every action is a bordered button with an icon, and Reset, Clear all, Expand / Collapse have icons; Copy LRE settings says when it has copied; the outputs look unavailable until the plan is complete.
- LRE setup: pacing and think time right after the load generators, "Start" explained, and a "hide the inputs" line while columns are cut off. Scripts toolbar: the actions on a row of their own. Load generators tile: "On-premise: 2 + 1 spare".
- One LRE setup table (Details › LRE setup): per script the Vusers, load generators, start, ramp-up, duration, ramp-down (DD:HH:MM:SS), pacing and think time; the same in Excel. It replaces the LRE settings text tab (the text stays for Copy LRE settings); Per script keeps only the calculation results; Load generators shows one row per machine.

### CDP Recorder

#### 0.3.3: the floating bar keeps its look in pop-ups; the empty-transaction warning is shown again; a clearer toolbar

- A pop-up window (a sign-in window, for example) showed the floating bar without its look: a grey square and plain buttons (BUG-179). The bar now makes its style sheet again for the page it is in.
- "No network requests were captured during …" appeared no more: starting the next transaction, now the usual way to end one, cleared it at once (BUG-180). It stays in sight again, in the toolbar, the floating bar and the page's live view.
- Toolbar: the buttons use the toolbar's own font and say Start recording, Stop recording and Start transaction; the purple chip and the transaction number are easier to read; in the dark theme Start next and Stop recording have white text on a deep colour (contrast 4.5 or more).
- Manual tests brought up to date: portal-session (the recorder closes itself after a saved recording, 0.3.2), portal-extras (reads the version from the sources), repro-multi-tx (no End button), capture-guide-screenshots (the floating bar covers the top of its test page); floating-bar checks that the bar in a pop-up has its look and waits for the grip before dragging.

#### 0.3.2: the floating bar really moves; the recorder closes after saving

- The floating bar could not be moved at a person's pace: its state arrives every 0.7 s and redrew the bar during the drag, which dropped it. No redraw while dragging now; and it moves by any part that is not a button, not only its grip. (The 0.3.1 test dragged faster than a redraw; it now drags over two seconds — and fails on 0.3.1.)
- Started by Start recording, the recorder closes itself — its console window too — once the saved recording's windows have closed (before: it waited an hour). The link runs it without a console window (Windows 10 1809 and later). A newer recorder started by the link replaces an older one still running, so an update is used at once.
- Temporary browser profiles earlier recordings left behind (a folder per recording, when the browser still held a file) are removed at the next start — one test computer had 107 of them, 173 MB.

#### 0.3.1: the floating bar goes anywhere

- The floating bar stays exactly where you drop it (before: it snapped to the top or bottom, left, middle or right), remembered for the next recordings as a share of the window; a double-click on its grip puts it back at the top, and the dock button still moves it to the top or bottom. A click on the grip without moving no longer moves it.

#### Version 0.3.0: the floating bar inside the recorded pages

- Every page in the recording window — new tabs and pop-ups too — shows a small bar at the top: REC, the time, the running transaction, one box to name the next transaction (Enter or Mark: the running one ends and the next starts — no End on the bar), the counts and Settled, Stop and save. The arrow opens the details: every transaction with its requests, rename (pencil), Undo last mark, the planned steps. The same rules as the page and the toolbar (one `startTx` in `server.ts`).
- Out of the application's way: drag it by its grip to the top or bottom, left, middle or right (remembered in `floating-bar.json` beside the allowed pages), minimise it to a REC dot, Alt+Shift+H hides it and brings it back. It gets slimmer in small windows (a 500 px sign-in pop-up keeps the box, Mark, Stop and the details).
- Never in the recording: it runs in its own isolated script world and talks to the recorder over the DevTools connection (no network request); it is hidden while the transaction screenshots are taken. Built so strict pages do not block it (Content-Security-Policy, Trusted Types) and kept above the application's own pop-ups (top layer; inside an open modal dialog, which would otherwise make it unclickable). Keys typed in it never reach the application.
- On by default; Script Studio's Start recording → More options → "Floating bar in the recording window" turns it off (or `--no-bar` when started by hand).
- One bar on screen: a new tab, window or pop-up takes the bar as it opens, and it follows you — it shows only in the recorded window you last clicked or typed in (the others hide theirs; it goes back when a pop-up closes). It used to show in every recorded window at once.
- The recording window opens maximised (`--start-maximized`); pop-ups keep the size the application asks for.
- One bar, not two: with the floating bar, a recording started from Script Studio opens no separate toolbar window (seeing both was confusing). The 10-second countdown after saving, Keep open and Close now are on the Script Studio page instead. The toolbar still opens when the bar is off, when the recorder is started by hand, and for the Allow question.
- No End anywhere: the page (Start recording live view) and the toolbar lose their End / End Transaction button, as the bar has none — the next name ends the running transaction, Stop ends the last one, Undo last mark takes a mark back (`POST /api/tx/end` stays for older pages).
- Setting the bar up never delays a new tab or pop-up: its commands are sent without waiting (the first try did wait, and a slow new tab lost its first request — found by `portal-session.mjs`).
- The pages expect 0.3.0 (`LATEST`). Tests: `tests/unit/cdpPageBar.test.js`; manual `tests-manual/floating-bar.mjs` (real recorder and Edge: 30 checks); `portal-ask.mjs` now starts from Script Studio's Start recording (the Recorder page is part of Script Studio).

#### Version 0.2.3: page title as a hint, rename, Undo last mark, script ID

- While recording from Script Studio, the title of the page on screen is offered as grey text in the transaction box; **Tab** takes it (never filled in by itself). The recorder reads it from the browser every 2 s (`pageTitle` in the status); its own pages are never offered.
- Rename a transaction (finished or running) with the pencil in the list; a name typed without a number keeps the old one's (`T02_Login` → "Sign in" → `T02_Sign_in`); a name used already is refused (`POST /api/tx/rename`).
- **Undo last mark** takes back the last Start or End: a transaction started by mistake goes, and its requests go back to the one before, which runs again (`POST /api/tx/undo`).
- Optional **script ID** (More options, e.g. SC01): the file is `SC01_Booking_<date>_<time>.har`, the HAR carries `log._perfx_scriptId`, and Script Studio's transactions are `SC01_01_…` (other recordings keep SC01 as before).
- Script ID: a value that is not right is shown under the field, in the window (it was a message behind it), with what to type — `SC01_01` gives "Type just SC01 — the numbers (01, 02 …) are added for each transaction"; the line under the field shows the file and transaction names that will be made.
- The page-title hint is not offered when that name is used already (a search on the same page keeps the page's title). The hint reads "(planned · Enter)" or "(page title · Tab)", shorter than before.
- Documented where the setup is kept and why clearing the browser does not affect it: one `perfx-recorder:` link in the Windows registry for the user (`HKCU\Software\Classes\perfx-recorder`), pages allowed in `%LOCALAPPDATA%\PerfX\cdp-recorder\allowed-pages.json`, only the Start recording choices in the browser, a temporary browser profile per recording, and how to remove it all — Help (new FAQ, Script Studio "How Start recording finds the CDP Recorder", privacy table), the ZIP's README, the user guide (section 11) and the READMEs. Help's HAR Explorer, Script Studio and What's New text follow the recent changes.
- The pages expect 0.2.3 (`LATEST`) and offer the download to older recorders; with an older recorder, rename and Undo are not shown. Tests: `harBuilder.test.js`, `cdpPortalMode.test.js`, `studioScriptId.test.js`, manual `tests-manual/portal-extras.mjs` (real recorder and Edge).

#### Version 0.2.2: one box on the toolbar (redesign step 5b)

- The toolbar names transactions the way the page does: type a name and press **Enter** — the running transaction ends and the new one starts, numbered for you (the next number shows before the box; *add to cart* becomes `T04_Add_to_cart`; a typed `T07_Pay` keeps its number and the next one is `T08_…`). The box stays while a transaction runs; **Start next** and **End Transaction**. A name used already, or an empty box with nothing planned, is refused with the reason under the box.
- Planned steps typed in Start recording (More options) reach the recorder: an empty Enter on the toolbar starts the next planned step, and the box shows which one is next.
- Starting a transaction while one runs ends that one properly, with its end time (BUG-145).
- `/api/status` reports `nextTx` (the next number and the next planned step); `/api/tx/start` takes `auto: true` (numbered by the recorder); `/api/session` takes `plan`. The pages expect 0.2.2 (`LATEST`) and offer the download to older recorders. The README in the ZIP and the user guide text describe the new box.
- Its messages, the README in the ZIP and the user guide name Script Studio, where recordings are started and opened now (the Recorder page is part of it); the guide's pictures are new.

### Recorder and Script Studio

#### Script Studio: the Download step shows what the script has

- A new layout: four counts, the script's choices (name, format, sign-in, think time, run-time settings), a table of the ZIP's files with what each is for (a click shows the file), and the format switch and Download at the bottom. Only what needs a look is listed as a warning.

#### Script Studio: choose Windows sign-in yourself

- Beside the steps, **Windows sign-in**: Auto (what the recording proves), Kerberos, NTLM or None, with the sign-in server. The script, the run-time settings and the username / password / domain parameters follow the choice; Undo takes it back (BUG-199).
- When a sign-in went through without a login form, Studio asks whether it is Windows sign-in, with Use Kerberos / Use NTLM / No.

#### Script Studio: Windows sign-in is found from evidence, not from the host name

- A recording of a site on an internal domain name that signs in with a login page is no longer set up as Windows sign-in (no integrated authentication, no `web_set_user`, no username / password / domain parameters). Windows sign-in is set by a Negotiate / NTLM challenge, an Authorization header, or a 401 the browser answered at the same address. A 401 nobody answered adds a note on what to do if the site does use Windows sign-in (BUG-194).

#### Script Studio, round 3: today's design kept, the top rows aligned

- The title row: the script on the left; on the right the note, Undo / Redo, one **script settings** button (it shows the format and the think time, e.g. "DevWeb · 3 s", and opens both), Open another, Open in HAR Explorer, Plan the load and Download ZIP. The step row: the four steps, and Back / Next at its right end.
- Domains: a server parameter is renamed in place — its name becomes a box with Save / Cancel (Enter / Esc) and "Use the default name"; the same checks, Undo and regeneration as the window had.
- Request details: its buttons in one row of the title bar — Leave out, Copy URL, Copy as cURL, Hide secrets, previous / next, close. The pop-up itself is unchanged.
- Correlate: the values in the script are the table's **In the script** filter (Open, Take out, Undo); the section below that listed them a second time is gone — every way that opened it shows the filter; its orange count of values with no source moved to the Values found bar.
- Test data: Add parameter beside the Excel buttons. Start page: a shorter band.
- The layout (Domains · Requests · Script), the request pop-up, the full-width correlation editor and Add manual correlation are unchanged. Proof: review of every Studio screen, old against new (266 behaviours, 6 intended differences), walk 170, journey old = new in both formats, golden harness, unit tests.

#### Script Studio, round 2: every screen looked at; Cards view retired

- On a laptop (under 1600 px) the portal menu folds to its icons while a recording is open in Script Studio, so the title row keeps its words (Open another, Open in HAR Explorer, Plan the load) and the requests their room; never when you opened or folded the menu yourself, and it opens again when you leave Studio. Domains is narrower on a laptop.
- Correlate: **Cards view retired** — everything it did is in the table and the editor (the engine's panel stays for the engine). With every value reviewed, one message offers what comes next (see the ones in the script, show the skipped, Test, Also suggest) instead of a footer of greyed buttons.
- In the script: the recording's note is one line with "read it" (not repeated in full); each correlation names its request as the table does ("Read from the response of #4 POST /as/token.oauth2", "Sent back in 1 request").
- The note: a long one shows as points; the sign-in note in plain words (no "SSO/OAuth redirect chain", "UPN format"); "read it" works after "Got it, hide the note" too.
- The editor, a value in the script: how it is read, in words ("A response header (state=) — chosen by the Correlation Advisor") instead of one greyed "Auto" button and "reads it by A response header"; no greyed Skip.
- Fixed: the footer's Test window was titled with the last value opened in the editor ("Test: State") while it tested all of them — now "Test: the 7 values in the script".
- Recording: no empty box in "In … — keep using your application" before the first page; the empty list says "Waiting for the first request".
- Plain words: "Add a correlation" and "Paste and detect" (sentence case, no "auto-locate all usage substitutions"); the second recording without "pattern mode" / "diff mode"; a long script name shows in full on hover.

#### A calmer Script Studio: one main button, controls where they act, no rows of greyed buttons

- Requests: a transaction's header has no coloured band; **Rename** and **Ungroup** show when the pointer or the keyboard is on it; its "n left out" is the link that shows the left-out requests and hides them again (no separate line per transaction — kept only in a recording without transactions). The name gives way first on a narrow panel, with the full name on hover. On a recording with one request per transaction, 7 transactions are in view at 1920 px instead of 5.
- **Filters** are in the Requests panel, beside New transaction (they filter that list); on a laptop the tool row no longer wraps onto a second line for them. Domains: **All on** / **All off** under the search, so the title keeps its room.
- One main button per screen: **Download ZIP** at the top is outlined (step 4 has its own); **Next** is soft while the step's own action is ready (values ticked, the editor open, requests being ticked, the name being edited); Back to the recording, Add parameter and a recording's Start (transaction) are outlined.
- Correlate with nothing found: one message with the three ways on (Add manual correlation, Can't find a value?, Also suggest other repeated values) instead of empty filters, zero counts and a footer of greyed buttons. "Warning" on In the script says "1 note" (its text on hover); the mode reads "One recording" / "Two recordings compared".
- The correlation editor: headings in the text font; no row of six greyed choices before a request is chosen (a value in the script shows only its own way of reading); the empty right side says "Choose a request on the left".
- Start page: the two cards look alike — the open card's dashed frame shows only while a file is dragged over it (the keyboard focus it gets after Open another is a focus ring).
- Fixed on the way: Enter on a button inside the request list (fold, Rename, Ungroup) opened the request's details instead of pressing it; the selection bar's Create transaction was cut off on a laptop.
- The editor shows only the ways of reading that work for the chosen response (no greyed JSON path / XPath / Header for an HTML page); the chosen way always shows.
- A recording with many dynamic values for the tests: `make-fixtures.js` makes `travel-booking.har` (7 transactions, 28 values found, 18 High — tokens, CSRF, a redirect ticket, ids, lists, a page state, a payment) and its second recording; `regression-tests/tools/studio/journey.js` takes it through every step as a user in both formats (18 correlations added, the ZIP read back), old and new giving the same script and ZIP files.
- Checks: the design review (`audit/review.js`) also finds a control cut by its panel (`cutoff`), besides the weight checks; Script Studio: 128 screens at 1366 / 1920 px, light and dark, no finding. Old page against new: 274 actions, 7 differences, all the wording above.

#### Open in HAR Explorer from Script Studio; back to the same work

- Script Studio's file bar has **Open in HAR Explorer** (in the portal, with a recording open): the same recording opens in the HAR Explorer.
- The Explorer's **Continue in Script Studio** goes back to that work: the correlations, transactions, test data and name stay, and the values added in the Explorer are added and applied — nothing is read again.
- When Studio has another recording open, Continue in Script Studio asks first ("Replace the recording in Script Studio?"); before, it replaced the work without asking (BUG-185). Cancel, Esc or a click outside keep it. An empty Studio opens the recording as before.
- Regression tool: `regression-tests/tools/explorer/roundtrip.js` (18 checks through the portal).

#### HAR Explorer: easier to read details, folded panels you can see, three ways to begin Find a value

- Request details (HAR Explorer and Script Studio's request window): the address breaks only after / ? & = (it no longer splits a word in the middle; copying it gives the same address); the tabs sit closer, so on a wide panel all seven fit on one row (a narrow panel still wraps them, never hiding one); the page preview shows a focus ring when the keyboard is inside it.
- HAR Explorer: **Hide secrets** sits with Copy URL and Copy as cURL (the address has the whole first line); a folded panel (Domains, Requests, details) is a filled bar that changes on hover, so it reads as a button; long domain names wrap instead of being cut; a narrow request list drops the timeline, then the size column, so the address stays readable (both are in the request's Timing and summary line); Find a value, before a value is chosen, lists three ways to begin.
- Nothing else changed: every request's details on every tab, Find a value's answers, Copy as cURL, the filters and the panels compared old against new on two recordings (only the intended differences), Script Studio's request window unchanged in behaviour.
- Regression tools: `regression-tests/tools/explorer/` — `behave.js` (old page against new: every request × every tab, the controls, Find a value for each suggestion, folding, the look) and `walk.js` (198 checks of the new parts, four widths, both themes).

#### Script Studio: Correlate in three sections, the recording's name, aligned start page

- Step 2, Correlate, has three named sections — **Values found**, **In the script** (was Correlation details), **Second recording** (was Advanced: second recording). Their bars are always in sight with what is in them (how many to review, how many correlations, values with no source); one is open and fills the height, so the step has no second scroll bar. Cards is inside Values found. On small laptops the table's buttons are in sight without scrolling sideways.
- Correlate and Test data start at the top, also after another recording was opened (the place scrolled to before was kept).
- The script's name is the recording's file name when none is typed (`My shop.har` → `My_shop`), in both formats: title, ZIP, .usr. Before: DevWebScript_Correlated / WebHttpScript_Correlated (still used when the file name has no usable letters).
- Start page: the two cards line up (icon, title, text, button); the link "How it works" is now "The four steps" (the top bar's How it works opens Help). Step 1: the single Script tab is a plain title.
- Regression tools: `studio/behave.js` reports a part that stopped or compared nothing as a fault (its domain step had emptied the script, so the Correlate and Test data parts compared empty lists); it now also compares In the script, Cards, the second recording, the names and the script panel (274 comparisons). `studio/walk.js` has 169 checks.

#### Script Studio: more room, every choice at once, Undo and Redo

- The start page has the same top band as every tool and two cards of the same size: Record in a browser, Open a recording (a click anywhere on the card opens the file window). How it works and How to record your journey are links that open windows with the same texts. The format is chosen in the workspace (remembered, as before); the old introduction with its Hide button is gone.
- Two rows above the panels instead of six: on a 1366 × 768 laptop the panels begin at about 165 px instead of 386.
- The script's name is the title (click it to rename). Under it: the recording, requests in the script, transactions, sign-in. "Up to date" / "Updating…" beside it.
- Undo and Redo (Ctrl+Z, Ctrl+Y) for every change: name, format, think time, filters, domains, left-out requests, transactions, server names, correlations, test data. After Undo the script is, character for character, the one before. Correlations taken off by a change that reads the recording again come back with Undo.
- Steps with their counts, Next / Back, format, think time and Filters on one line. The recording's message is a note button.
- A click on a request opens its window, as before; the code of the request opened last is marked in the script. Find in this file. The domain parameter itself is clicked to rename it.
- Requests the page repeats in the background and that are left out are no longer counted as in the script; they say so in the list ("repeats in the background"), and those that run once too.
- Escape closes the request window wherever the focus is. Correlate and Test data: one line for the heading, the text behind a question mark; a Correlate row takes two lines, never a sideways scroll.
- Scripts and ZIPs do not change (golden harness). Every other behaviour is the one before: `regression-tests/tools/studio/behave.js` does the same user actions on the old and the new page and lists each difference.

#### Script Studio: Generate (UUID) in the correlation editor

- The editor's "How to read it" has a choice **Generate (UUID)**: any value, not only one the browser made, can be made by the script instead of read from a response. Step 1 (the response) is not needed and says so; the code shows the line the script gets; a recorded value that is not a UUID gets a warning. Another choice, or Undo my changes, puts it back.

#### Script generation: VuGen random values without 0000 and seeded per Vuser

- VuGen scripts from the converters and from Script Studio made their UUIDs and random tokens from bare `rand()`, which gives 15 bits: every UUID began with `0000`, and nothing seeded it per Vuser, so two Vusers could send the same values. Now each 16-bit group mixes two `rand()` calls, seeded once per Vuser from the time and the Vuser id; a JMeter `UUID.randomUUID()` gives a real version 4 UUID. Proved on the real VuGen engine (BUG-152).

#### Script Studio: generate a UUID the browser made

- A UUID the page made (an `X-Request-Id` or correlation id in a header, the query string or a JSON body) can be generated by the script: **Generate a UUID** on its row (**Generate UUIDs** on a row of renewals), then Add to the script. The script makes a new UUID before the first request that sends each recorded value — renewed where the recording renewed it, kept for the iteration where it kept it — in every place it is sent. VuGen: one helper, `perfx_uuid()`, at the top of Action.c (each 16-bit group from two `rand()` calls, seeded once per Vuser from the time and the Vuser id); DevWeb: `load.utils.uuid()`, never inside `Promise.all`. Checked on both real engines: valid version 4 UUIDs, renewed and kept as recorded, new each iteration, no recorded value sent.
- The Correlation Advisor now finds UUIDs sent in a request header or the query string that no response sends (before, only request bodies were looked at), named after their field (`xRequestId`, `traceId`).

#### Script Studio: values made in the browser are said so, and left out

- A value that no response sends before the page sends it (a hash or an id made by the page's own scripts) is marked "Made in the browser" in the Correlate table, on its card and in the editor, and cannot be ticked into the script: there is nothing to read it from — before, ticking it gave a boundary that read the wrong text (BUG-151). A value a left-out request's response has is not one of them. Choosing a response yourself in the editor still works.

#### Script Studio: a value with no JSON path is read from its page

- A Correlation Advisor value without a JSON path (Medium) is read from the response that has it, with boundaries whose first match is the value — before, ticking it gave the value's own first 8 characters and no right boundary (BUG-144).
- A form post (`csrf_token=…`) is no longer suggested as one value; its token is suggested on its own, as before.

#### Script Studio, correlation editor: Test in a window, a calmer column

- Test opens its result in a window: what it reads (every value of a list), every place the value is sent back with the value that request sent (Same / Another value), the second recording. The editor's column keeps one status line.
- A list that is part of the matches (the options of one `<select>` on a page with several) is tested with its own values — before, Test counted every option of the page (14) while the editor said 7; the window says which matches the list is.
- Up / Down, Page Up / Down, Home and End scroll the editor's column even when the focus is not in it (on Cancel, after a click on its edge): the column the pointer was over, else the left one.
- "Which value is sent back" (a list's use) is compact: one line per choice, the chosen one explains itself.
- Test shows what a list sends, iteration by iteration, for the choice made: one at random (a sample, Pick again), the next one each iteration, or always value N (a position past the end of the list fails the test).
- Script Studio's dialogs open centred (the classic stylesheet's reset had put them in the top-left corner) and move by their title bar.
- The sidebar's CDP Recorder badge (Running / REC) reads at 4.5:1 in the light theme.

#### Script Studio: Plan the load in Workload Modeller

- Script Studio has **Plan the load** in the file bar and in step 4, as the converters do: the same ZIP as Download ZIP (built in the browser, nothing downloaded) opens in the Workload Modeller with the script filled in. The hand-over is one shared helper for Studio and both converters (`portal/plan-load.js`).

#### Script Studio, Correlate: every correlation editable, Test, panels that resize

- The correlations Studio's own engines find (pattern, second recording, value-based, PKCE) are listed in the Correlate table with the Advisor's values, "Found by Studio", already in the script. Correlation details has **Edit** and **Remove** on every correlation (Edit opens the editor with the response, as for the Advisor's values; Remove with Undo); a removed one stays out when the recording is read again. Before, a click on one only said to use the Cards view. PKCE values are labelled made while the script runs and open read-only.
- **Test** in the editor and in the table's footer (the ticked values, else the ones in the script): what each extractor reads from the recorded response, whether every place it is sent back sent that value, several different matches, and with a second recording whether the value changes. Checked against the recording only.
- The editor's two panels can be resized (drag the bar between them, or its arrow keys; double-click puts it back) and each hidden to a rail; remembered. Values read from a response header open on the Headers tab; the live check reads header query values and HTML elements too.
- Fixed: content showed in a 14 px strip under the editor's sticky buttons when the left column scrolled.
- The script is unchanged by all this (Studio golden harness, one browser at a time: every script and ZIP identical; the usage statistics count the engines' correlations once).

#### Script Studio: every step fits the window

- Correlate, Test data and Download use the whole width beside the sidebar, lined up with the step bar (they were capped at 1500 px, Download at 920 px, and centred). The Value column of Correlate widens with the window.
- Correlate fills the height: its table scrolls inside the card and the bar with Add to the script stays in view; the correlation editor and Add manual correlation fill the height too, each column scrolling on its own and the response growing with the window.
- Test data scrolls once (no box inside a box); its column headings stay at the top.
- Download: the Ready list beside the script files with their code (file tabs, Copy).
- Below 900 px the step bar keeps the same side margin as the panels.
- Layout only: the Studio golden harness (one browser at a time) gives byte-identical scripts and ZIPs.

#### Select options written any way, editing a correlation in the script, manual correlations in the table

- A <select> whose options are written with other attributes first (`<option selected="selected" value="Denver">`) is a list too: options are read by a regular expression with every match (`<option\b[^>]*?\svalue="([^"]*)"`; VuGen `Ordinal=ALL`, DevWeb `occurrence: load.ExtractorOccurrenceType.All`) — in the editor (click an option and List, or select the whole <select>) and in the Correlation Advisor's own select lists. Proved on both engines with the first option selected and plain city names (`studioextract.js` select-city-random).
- Edit a correlation in the script: the editor's button is Edit; the correlation is out of the script while it changes, Save to the script puts the changed one in, Cancel (or Discard when leaving) puts the one before back exactly — in the same place among the extractors (Take out and Undo keep the place too). A click on an item of Correlation details opens it in the editor.
- Manual correlations are in the table: To review / In the script / Skipped / All show how many each holds, and after Add the table shows In the script with the new rows marked.
- Test data: a parameter whose every use is read from the page by a correlation (a list of a select's options) says so.
- Correlation details names a list by how it is used: List, Random, Next, No. N.

#### The old random list code removed (REFACTOR-002)

- Nothing made the old random list type any more (every list uses one picker); its code in the generators is gone. The scripts are unchanged: golden harness identical, every engine case passes.

#### The Correlation Advisor finds lists in a select by itself

- A page that offers generated-looking options in a `<select>` (flights, slots, accounts) of which a later request sends one back gets one High suggestion: the list of that select's options (only its own, when the page has others), each place using the value at the position recorded — or One at random / The next one each iteration / Always the same one in the editor. Plain choices (economy, blue) are not suggested. In the table: List of values, Options of a select, n values. Proved on both engines (`studioextract.js` advisor-select, advisor-select-rotate).
- A list's value in the table shows how many values it has (it showed a character count).

#### One random picker for every list

- One at random — chosen in the editor or with the Rnd switch of Correlation details, for the Correlation Advisor's lists too — now uses the same picker as the lists made in the editor: one value picked once per iteration, sent to every place in both formats (DevWeb used to pick again for each place). Proved on both engines (`studioextract.js` list-random: both fields send the same new value).

#### Lists in Add manual correlation: a select's options, a JSON list, and how each is used

- How to read it adds List: every value like the one chosen — the options of a `<select>` (only its own, when the page has others), the same field in every item of a JSON list (`$.seats[*].id`), the text of repeated tags. Selecting a whole section (options, part of a JSON array) makes the list of what is inside it. A single value that is one of a list says so, with a link to read them all.
- Which value is sent back, for any list (also the Correlation Advisor's): Every value, as recorded; One at random each iteration; The next one each iteration (round again); Always the same one (a position).
- The script: VuGen `Ord=ALL` / `SelectAll=Yes`, `{name_K}`, a picker (`web_js_run`, JavaScript engine switched on) before the first use; DevWeb `occurrence: load.ExtractorOccurrenceType.All` / every match, `load.global.name[K-1]`, the pick after the list is read (`load.config.runtime.iteration` for the next one). Proved on both engines with two iterations against a recording whose values changed (`studioextract.js` select-recorded, select-rotate, json-nth, json-random).
- Values a page uses to shape itself (a form field's name, an HTML id, type, class …) are no longer marked as values sent back.

#### Several values at once in Add manual correlation

- Keep, pick another puts the value shown in Values to add (top of the editor) and starts the next one — from the same response or another request; kept values are marked green in the response, their names count as taken. Add all n to the script puts them all in, with one regeneration; Cancel with kept values asks first. The editor's buttons stay in view while it scrolls.

#### Clearer selections in the correlation editor, a calmer Correlate page

- A value selected in a response gets boundaries a person can read: the left one widened by whole tokens (`name="csrf-token" content="`, `"nonce":"`) while it still reads exactly that value first; a regular expression built from a selection uses them too.
- Regex chosen on a JSON response gives a regular expression (it gave a JSON path).
- Add manual correlation no longer marks addresses and file names a page links to (`/login`, `nav.pl?in=home`, `home.html`) as values sent back.
- Correlation details and Advanced: second recording have the same header as Correlate (icon, one-line lead); steps 2 and 3 sit on the page instead of inside a white frame.

#### A list sent back by a later request now sends the values read from the response (BUG-150)

- A list the Correlation Advisor reads with every match (for example the image keys of a product list) was read but never used: the later request still sent the recorded values. Now each place sends the value at the same position in the list (VuGen `{name_K}`, DevWeb `load.global.name[K-1]`), or one picked at random when One at random is chosen. Proved with both engines against a recording whose values changed.

#### A list's options in the correlation editor (Script Studio in steps, part 7)

- A list (the response sends several values) shows "How the list is used" in the editor: Every value, as recorded, or One at random each iteration — now also before it is in the script (the Rnd switch of Correlation details was only after). A list sent back rebuilt shows its fields, One item for each value of (the loop), and Fill the missing paths. Options on a list row opens the editor; the values of the list are marked in the response.
- The scripts are the same as with the cards and the Rnd switch (checked in both formats).

#### Regex and XPath in the correlation editor (Script Studio in steps, part 6)

- How to read it adds Regex (the first ( ) group of a regular expression is the value) and XPath (XML responses; element names without a prefix match in any namespace, /@name reads an attribute), tested as you type. Selecting a value fills them in; names come from the field (sessionToken, nonce, buildId).
- The script gets web_reg_save_param_regexp / web_reg_save_param_xpath (VuGen, with local-name() steps so a SOAP namespace matches) and RegexpExtractor / XpathExtractor (DevWeb). Proved with both engines against a copy of the recording whose values all changed.
- Add manual correlation also marks values inside a page's script ("name":"value") and the text and attributes of XML.

#### A richer look (Script Studio in steps, part 5)

- The step line: a card per step, the current one raised in the brand colour, the steps before it ticked (or ! when something there is worth a look), the line filled up to the current step, each note a coloured pill (amber worth a look, green done). On narrow screens the four steps keep their own row.
- Add manual correlation and Can't find a value? sit in the Correlate header, Add manual correlation highlighted; the filters have their own row.
- Correlate, Test data and Download open with an icon tile and a short lead; ticked rows are marked on their edge, the row under the pointer is highlighted, the footer is tinted; on Download the things worth a look are amber.
- Buttons read as buttons: a light lift and a brand-coloured icon; the plain-text buttons of the panels (Find a value, Show left-out, Collapse all …) get a surface.

#### Add manual correlation in the editor (Script Studio in steps, part 4)

- Add manual correlation opens the correlation editor instead of the old dialog: the request on the left (by default only those whose response has a value a later request sends back, with a filter), its response on the right (Body / Headers). The values a later request sends back are marked: click one, or select any text. How it is read (JSON path, Boundaries, Header), its name, the code and where it is sent back fill in; Add to the script puts in this value only.
- When the Correlation Advisor already lists the value, the editor says so and opens it instead.
- The editor's response has a Headers tab for every value (click a header to read the value from it).

#### Take out, renewals, names, more suggestions (Script Studio in steps, part 3b)

- Take out: a value in the script can be taken out again from the table or the editor (Undo puts the same correlation back); then it can be changed in the editor.
- A token the server renews (the same name and field, a new value each time) is one row, Renewed, that opens to each renewal; tick, name and Skip apply to all. The script is as before (each renewal is read again under the same name).
- Step 3 has a Test data heading and the same width as step 2.
- Names: the field's own name or with a p in front (pSessionId), remembered; names typed by the user, manual ones and values in the script are not changed.
- Also suggest other repeated values: values a JSON response sends and a later request sends back that the Advisor leaves out (under 10 characters, numbers, past the first 20), as Medium, not ticked; test data values and common words are left out.

#### The correlation editor (Script Studio in steps, part 3)

- Review on a row of the Correlate table (or a click on it) opens one value at a time, with previous / next: why it was found, the response it is read from (requests that have the value are marked), how it is read (Auto = the Correlation Advisor's choice, JSON path, Boundaries, Header), tested as you type, the name and the code the script gets; on the right the response with the value marked (select or double-click a value to read it from there) and every place it is sent back. Accept & next ticks it. A value no later request sends back cannot be accepted; one already in the script is shown, not changed; Undo my changes returns to the Advisor's choice. A Medium value with no known source now asks for the response that has it instead of an 8-character boundary (BUG-144, in the editor). Regular expressions and XPath are not offered: the script generators have no extractor for them. Without a change in the editor, the scripts are the same.
- A new recording starts the Correlate table's filters again (To review).

#### The Correlate table (Script Studio in steps, part 2)

- Step 2 shows the Correlation Advisor's findings as one table: tick, name (editable), what it is, the value and its length, comes from, sent back in, confidence with the reason. High values come ticked when the step opens. Search, type and confidence filters; To review / In the script / Skipped / All; Select all high, Clear selection, Skip / Put back, Add manual correlation, and Can't find a value? (Find a value, Paste & Detect, the second recording). Nothing reaches the script before Add n to the script; leaving the step with ticked values asks (Not now keeps them). The engine's cards stay one click away (Cards), with the list options. The same engine calls as the cards: the scripts are the same.

#### Script name and think time (Script Studio in steps, part 1b)

- Step 1 has a settings bar above the filters. **Script name**: the ZIP and the .usr file take it (letters, numbers and underscores; empty keeps the default name, WebHttpScript_Correlated / DevWebScript_Correlated). **Think time between transactions**: Fixed (3 s by default, as before, or any number of seconds), As recorded (the pause in the recording, in whole seconds) or None; remembered per browser. Nothing changes in the script until you choose something else.

#### Script Studio in four steps (Script Studio in steps, part 1)

- The workspace now has a step line under the file bar: **1 Requests** (filters, Domains, Requests and the script, as before), **2 Correlate** (the Correlation Advisor, the whole width), **3 Test data** (the table, the whole width) and **4 Download** (what is worth a look, the files in the ZIP and Download ZIP). Each step says what is waiting (for example "4 values to review"); Next / Back move between them and no step blocks another. Download ZIP and Ready to download? stay in the file bar on every step. Every link that opened a tab before (Ready to download?, request details, Show an example) opens its step; a new recording starts at step 1. The scripts and ZIP files are unchanged.

#### Open another: an empty box for the next file

- "Open another" now shows the start screen's drop box empty and ready (Browse file, no green file name, no close button), so the next recording can be dropped or chosen straight away. The open recording stays named in the bar above with "Back to the recording" and is replaced once the new file is read.

#### Fixes found while recapturing the guides

- Script Studio's file bar names the recording's transactions as the HAR Explorer does: START / END bookmarks, a CDP Recorder recording, or the page loads of another HAR (it said "CDP Recorder" for every HAR with pages) — BUG-148.
- The HAR Explorer's "Open in Script Studio" message no longer says to click Analyse; its tooltips name Script Studio instead of the Recorder.
- The HAR Explorer illustrated guide: all pictures retaken in the current look, the numbered marks placed from the page, text for the Domains panel, Dynamic values, Find a value over the page and Source / Replaced in; the Recorder section removed.

#### Closer to the agreed mockup (redesign step 6b)

- Correlation Advisor cards as in the mockup: the value in a box, Source and Replaced in on one line each, Accept / Skip / **Show request** (opens the request that sends the value) stacked on the right, an applied card outlined in green with **In the script**; a **Scanned** mark beside the title.
- Sidebar: **REC** in red on Script Studio while the CDP Recorder records (Running when it only runs).
- Correlation Advisor: **Show an example** opens a request that sends a value back, on its Dynamic values tab.
- Domains in three groups, as in the mockup: In the script, Not in the script, and Analytics / ads: always left out — each folds (remembered).
- Fixed: the Hide secrets label in the request details was squeezed to one letter (a class name shared with the How to record guide's icons).
- Script Studio request details: **Leave out** takes this one request out of the script (the left-out line says "left out by you"); **Put back** brings it back, and the script is exactly as before. A request left out by its type, domain or a rule is changed there.
- Fixed: after you answered the Background requests question for a recording, every change (a type, a domain, a transaction) asked it again; now it asks once per recording and keeps your answer — the Background chip changes it (BUG-147).
- HAR Explorer: request details have the **Dynamic values** tab, as in Script Studio — the same list from Studio's own engine (traced to an earlier response, or no source found), a value opens Find a value, a source opens that request.
- Find a value (HAR Explorer and Script Studio): the trail is two sections, **Source** and **Replaced in · n** (Sent in when the value has no source), one row per place; in the HAR Explorer, Find a value opens as a sheet over the workspace with a blurred backdrop (close button, Esc or a press on the backdrop closes it).
- HAR Explorer: the filter bar folds (Filters), the types have All / None, "Show left-out" is the eye button in the Requests header, and Hide secrets is a button in the details header.
- One purple look on every page: Home, Help, the sidebar and top bar, the admin pages, Postman / Bruno, JMeter and the Results Analyser take the purple of Script Studio, the HAR Explorer and the Workload Modeller (accent, page background, header bars), both themes.
- HAR Explorer: the file bar is a band across the page, as in Script Studio; on wide screens (1250 px and more) the Domains list is a panel on the left of the requests, always open, with an on / off switch per server (narrow screens keep the pop-up).
- Script Studio: the filter bar fits on one line; a request type with no request in the recording is not shown; tick boxes are always in sight on the request rows; Domains have on / off switches; the script's file tabs wrap instead of scrolling out of sight.
- A hovered request row and a hovered transaction row keep 4.5:1 contrast in the light theme.
- Request details in Script Studio: the workspace behind is dimmed, and a press outside closes the details (a press on another request shows that request).
- Sidebar as in the mockup: the menu toggle is at the top beside the brand (Ctrl+B as before); purple brand mark and current item; Script Studio and HAR Explorer show their one-line description.
- Correlation Advisor: Scan again, Paste & Detect, Add Manual and Find a value as one row of buttons; the footer (counts, Accept all high, Apply & Regenerate) stays in sight.
- Test data: the choices keep their words (the table scrolls sideways in a narrow panel).
- Request details in Script Studio: a blurred backdrop behind the details, as in the mockup; a press on it, or anywhere in the portal around Script Studio (sidebar, top bar), closes them.
- HAR Explorer, as in the mockup: the Domains panel shows one server per row (switch, name, requests), All on / All off in its header; Domains, Requests and the details each fold to a rail with the button in their header (remembered); the address filter sits at the top of the request list; "Show" before the type chips, each with its coloured dot.

#### The Recorder is part of Script Studio (redesign step 6)

- One tool from recording to download: **Script Studio** records (Start recording), shows the requests, writes the script at once, correlates and sets the test data. The Recorder page is removed; the sidebar, Home and quick search lead to Script Studio, and old Recorder links and bookmarks (`…/recorder`, `#/record`, the Help link) open it.
- "How to record your journey" moved from the Recorder page to Script Studio's start screen, with every word of both ways (CDP Recorder, Bookmarks + DevTools) and the bookmark buttons; folded until opened, the chosen way remembered. "Not set up yet?" opens it.
- One script generator for recordings: Script Studio's. Its tests now hold what the Recorder generator's tests checked (form posts, JSON bodies, page resources, server parameters in every place).
- Quick search: Start recording opens Script Studio with the recording window; a result whose title is exactly what you typed comes first.
- Sidebar: Script Studio first under Create scripts ("Record · correlate · download", with the Running badge of the CDP Recorder), then the HAR Explorer.
- Help: one Script Studio section for recording, the workspace, correlation and test data (the Recorder section folded into it, the screens described as they are now); Quick start, tools table, FAQ and the HAR Explorer section updated.
- Usage statistics keep counting recordings as `recorder` (one per recording made with Start recording) and opened recordings as `studio`.
- Fixed: in VuGen scripts, a server name inside a request body stayed as recorded instead of its server parameter (BUG-146).
- The HAR Explorer and Script Studio give the same transactions and left-out requests on every sample recording (BUG-142 closed).

#### Script Studio: one workspace (redesign step 2)

- A new Script Studio page: a start screen (Record in a browser, Open a recording, the script format) and one workspace. The file bar shows the requests in the script, the transactions, the sign-in found, a format switch, Open another and Download ZIP. Below it: the notices, a filter bar, Domains, Requests, and a panel with the Script, the Correlation Advisor and Test data tabs. The purple brand of the Workload Modeller.
- A recording is read as soon as it is opened: no Analyse button, no processing page and no Start over. Changing the format rewrites the script at once; changing a type, a domain or a transaction reads the recording again in under a second. When correlations applied in the Advisor would be lost, the page asks first.
- Filters in one line: the eight type buttons with their counts, Default / All / None, "Should I include Img / CSS / JS / Font?", and Leave out: Analytics / ads and OPTIONS (now a choice, on by default as before), plus Background when the page repeats requests by itself.
- Domains: the domains in the script first, with their server parameter and Rename; the left-out ones folded; search, All on / All off, and a warning before leaving out a domain the journey needs (a page, a redirect, sign-in, cookies).
- Requests: one list grouped by transaction, with only the rows on screen drawn, so a 30 MB recording stays smooth. Left-out requests sit behind one line per transaction with the reasons ("Show left-out" shows them all). Each transaction folds. Filter by address, tick requests and use New transaction (Shift-click ticks a range). Rename and Ungroup each come with Undo. The transactions you make are kept when the recording is read again, and the script numbers them in journey order.
- "Ready to download?" next to Download ZIP lists what is worth a look (suggestions not reviewed, the warning, background requests, test data, server names); it never blocks the download.
- Panels hide to a rail and come back with one click; the gaps between them can be dragged. Fits laptops (1366 × 768, 1536 × 730) and office desktops up to 3840 × 2160; under 1100 px the panels stack.
- The second recording (diff mode) is under "Advanced: second recording" in the Correlation Advisor tab, with "Record it now".
- The usage statistic counts one Script Studio use per opened recording, not one per reading.

#### Recording made easy (redesign step 5)

- Start recording: one box for transactions — type a name and press **Enter**: the running transaction ends and the new one starts. The number is added for you (shown before the box: *add to cart* becomes `T04_Add_to_cart`); a name typed with its own number (`T07_Pay`) keeps it and the next one follows it (`T08_…`); a name used already is refused. **End** ends the running one without starting another.
- Optional **planned steps** (More options, remembered): press **Enter** on an empty box to start the next planned step; the list shows what is done and what is next. The first transaction is numbered too (*Launch* → `T01_Launch`).
- Help and the recording guide describe the new box. (The toolbar of the CDP Recorder keeps its own buttons until its next version.)

#### Test data table (redesign step 4d)

- The **Test data** tab is a table of the parameters for values the user typed: rename (the script follows), **Take value** (next row, random, unique), **Update** (each run of Action, or once per user), **File** (the shared data file — values that belong together stay on one row — or a file of its own), the number of rows, and Remove (the recorded value stays in the script) with Undo. The choices are kept when the recording is read again.
- **Add parameter**: a name and the value as it was typed; every form field, JSON body field and query parameter that sends it uses the parameter. A value the server sends (a correlation) or a value no request sends is refused with the reason.
- **Download as Excel / Upload Excel**: one column per parameter, one row per user; the rows read back go into the data files of the ZIP (`.dat` for VuGen, `.csv` for DevWeb), with `ParameterFile.prm` / `parameters.yml` set from the choices. Without choices the files are exactly as before.
- Only the last change can be undone: a new change removes the older Undo messages (an older Undo also took back everything done after it).

#### Find a value in Script Studio (redesign step 4c)

- **Find a value** in Script Studio (Requests header, Correlation Advisor header, a value in Dynamic values, or select text in a request's details): where a value first came from, every request that sends it back, and what to do — the same answer as the HAR Explorer (one shared module, `portal/find-value.js`), with Studio's request numbers. Suggestions put the Correlation Advisor's own first (marked "Advisor").
- **Correlate this** shows the extractor in the script's format and **Add and apply** puts it in the Correlation Advisor and the script at once; a value the Advisor already has says so. A request in the answer opens with the value marked and "Back to Find a value".

#### Dynamic values tab (redesign step 4b)

- Request details in Script Studio have a **Dynamic values** tab: the Request Inspector for that request. Values traced to an earlier response show their source request (a click opens it) and **Add** (a card in the Correlation Advisor); values that look dynamic but have no source offer **Paste & Detect** with the value filled in. A value the Advisor already suggests says "In the Advisor", and its source is the Advisor's (which also reads HTML pages and hidden fields), so both places give the same answer.
- The Correlation Advisor tab points to it; the Request Inspector block is no longer in that tab. "Open the Correlation Advisor" in the tab goes straight there.

#### Correlation Advisor: Source and Replaced in (redesign step 4a)

- Every Advisor card names the request the value comes from (**Source**) and where the script puts the parameter (**Replaced in**) as "#18 POST /path", with the JSON path, form field, header or query name. A click on a request opens its details.
- "+n more" opens the list of every place the value is replaced (Source first); a click on a request there opens it.
- **Accept all high (n)** next to Apply & Regenerate accepts every High-confidence suggestion still pending.

#### Request details (redesign step 3)

- Script Studio: click a request (or press Enter) to see its details beside the list: Headers, Payload, Response, Preview, Cookies and Timing, with Copy URL, Copy as cURL and Hide secrets. Previous / next and the arrow keys move through the list; Esc closes. On desktops 2400 px and wider the details are a fourth panel instead of a sheet.
- One details view for the HAR Explorer and Script Studio (`portal/request-details.js`): the Explorer shows exactly what it showed before.
- HAR Explorer: the request list hides to a rail (the details get the room) and comes back with one click; remembered. The Explorer takes the purple brand of Script Studio (`portal/brand.css`).
- The Script Studio usage record counts the last reading of an opened recording (a second recording opened during the first reading is counted as the diff reading).

#### One rule set for which requests go into the script

- The Recorder and Script Studio now decide which recorded requests go into the script with the same rules, from one shared file (`shared/request-filter.js`): the same request types, the same domain switch, the same always-left-out requests (pre-flight, reports, WebSocket, analytics, browser prefetch). The same recording gives the same requests in both tools — before, for example, 15 against 16 or 11 against 8 (BUG-142, first part).
- Script Studio's type buttons are the Recorder's: Doc, Fetch/XHR, JS, CSS, Img, Font, Media, Other, starting with Doc, Fetch/XHR, Media and Other on. A file is typed by what it is (`.css`, `.js` or a static content type) before the browser's label, so a favicon answered as HTML is an image.

#### Correlation Advisor

- A value the server keeps in an HTML hidden field and a later form post sends back is found under any field name (`userSession`, `state`, `nonce` …), as a High-confidence card with a boundary read from the page — before, only JSON responses and known CSRF names were read, so such a value stayed hard-coded in the script (BUG-141). Typed test data echoed into a hidden field is left alone.
- A CSRF token found on an HTML page gets a boundary extractor from the page (`name="authenticity_token" value="` … `"`) instead of a JSON path named after the field, which captured nothing on replay (BUG-143).
- Paste & Detect adds its correlation as a card in the Correlation Advisor ("From Paste & Detect"), applied at once, with one message saying where the value is extracted from and how many requests use it (BUG-137).
- Paste & Detect extracts from the recorded response that holds the value, not from the request before the one picked in step 3 (or the first request when none was picked); it finds the uses in query strings, form fields and URL paths too (BUG-137).
- Paste & Detect boundaries capture the right value: widened until their first match is the value, as the HAR Explorer does — `name="visitor-hmac" content="` instead of `content="`, which took the first meta tag on the page (BUG-138).
- Correlation names are made safe as parameter names (`visitor-hmac` → `visitor_hmac`) in Paste & Detect, Add Manual and the card name; a hyphen broke the DevWeb script (BUG-139).
- The Correlation Advisor is shown whenever a recording is loaded, also when it found nothing, so Paste & Detect, Add Manual and the Request Inspector are always at hand (BUG-140).

### Portal

#### Home: one question and four cards

- The Home page is much simpler. It asks "What would you like to do?" and shows four cards: Create a script (Script Studio, with a link to look inside a HAR file first), Convert a file (Postman / Bruno or JMeter), Plan the load (Workload Modeller) and Analyse results (Results Analyser). The developer tools are one quiet line of buttons below (only while they are on), and the footer has the privacy note and the Quick start, Documentation and FAQ links.
- Gone from Home: the picture of inputs and outputs, the five-step workflow list, the three help tiles and the privacy box. The explanations they held are in Help & guides (Quick start, Overview). Every tool is still one click from Home, and the sidebar is unchanged.

#### Home picture: a long label wraps inside its row (BUG-191)

- In the welcome picture the label "LRE scenario (Vusers, pacing)" ran out of its box at window widths of about 1280 to 1366 px, in both themes. A label in the output list now wraps inside its row when the column is too narrow; the row keeps its height, so the box, the arrow and the wires are as before. Measured at six widths in both themes: no label is longer than its row any more.

#### One start page for every tool, as Script Studio

- Postman / Bruno, JMeter, Workload Modeller, Results Analyser and HAR Explorer open on the same start as Script Studio: a short band (icon, name, tagline) and two cards in the middle of the page — the main action (add your files, drop your scripts, pick the run, drop a .har file) and "What it does".
- "What it does" holds the band's old text word for word and its three steps as one line (for example LRE raw results → Analyse → Report), then each tool's own extras: What gets generated (converters), No scripts at hand? (Workload Modeller), What you get (Results Analyser), When to use it (HAR Explorer).
- Results Analyser: What is read and Very large runs fold, so the start fits a laptop screen. The handwritten captions under the old band pictures are gone.
- Nothing else changed: every button, file input and text is still there (old against new: Explorer 616 behaviours, Analyser 234, Workload Modeller 392 — only the start text differs; the converters' 65 runs give the same scripts).
- On very wide screens the two cards grow to 80% of the page; on narrow ones they stack.
- Afterwards: Workload Modeller's drop area sits in a card with the privacy line, as on the other tools, and its band no longer sits 16 px low; the three-step line never starts a row with an arrow; "What it does" keeps its words in the middle when the card beside it is taller; the converters show How it works · Open the Help once, under Convert; HAR Explorer's When to use it list is spaced as the others.
- HAR Explorer: while Find a value is open, its Add to Script Studio is the only main button (the file bar's Open in Script Studio becomes a plain button until it closes).
- Fixed: Results Analyser tabs clicked while a run is read (BUG-188); a converter message left over another tool (BUG-189).


#### The menu's tooltip no longer stays over the page

- With the menu folded, a clicked item kept its tooltip (it opened on focus, and the focus stays on a clicked item) — after dropping a file the label stayed over the page. It now opens on hover or keyboard focus only and closes on a click.

#### Clear is now Start over

- The top-bar button that resets the tool you are on (Script Studio, Postman / Bruno, JMeter) is called **Start over**, as in the Workload Modeller: it said Clear, beside Studio's own Open another. What it does is unchanged.
- Postman / Bruno and JMeter: while the script or a domain is being renamed, its **Save** is the one main button; Download ZIP waits, outlined (the design review's one-main-button check).

#### No sideways scroll on narrow screens; old styles removed; route tests

- At 900 px and below the Home welcome band and the converters' top band were 2 px wider than the window, and the Results Analyser's band 12 px when its frame was 700 px wide or less (BUG-133). No portal page or tool frame scrolls sideways now, from 360 to 1300 px.
- The portal page's own style block lost 204 rules (676 lines) that could no longer match anything — the old navigation bar, the old converter form and the old Home. Every element's computed style on every page state was compared before and after: identical.
- `tests/unit/serverRoutes.test.js`: every server route at both addresses (the bare root and /converter), each with its own answer; the admin data never answers signed out.

#### Admin pages: purple sign-in, every period in sight on a phone

- The admin sign-in page uses the purple of every other page (it was still blue).
- On a phone the period buttons (7 days … All time) wrap instead of running off the side, so All time can be reached.

#### Home and Help: every tool in the picture, Plan the load, "In this section", FAQ topics

- Home: the six tools in two rows of three, every card the same size (before: four, then two wide ones with a gap); the picture lists the LRE scenario (Vusers, pacing) among what comes out; "Your workflow" has **Plan the load** (Workload Modeller) before "Run the load test"; **Documentation** opens the tool guides (Overview) — it opened Quick Start, as the card beside it does.
- Help: Quick Start has **Path F — Plan the load** (six paths, three to a row); a long section lists its own headings beside the text (**In this section**, on wide screens: it stays in view while you read and marks where you are; a click goes there); the FAQ has topics (General, Script Studio, Converters, Recording, Sign-in and security, Results) that show only their questions — every question stays, search finds them all.
- No Help text was removed (word-by-word check against the Help before); every Home link and Help section works as before.
- Regression tools: `regression-tests/tools/portal/` — `behave.js` (old portal against new: every Home link's destination, every Help section's words, the sidebar list, Previous / Next, search, the FAQ, the look) and `walk.js` (69 checks of the new parts, four widths).

#### Script Studio: a large request-details window; the editor shows the whole response

- A request's details open as a large window over the workspace, centred (as wide as 1440 px), moved by its bar.
- The correlation editor never hides the value: a long response was cut at 200 000 characters even when the value (a token at the end of a sign-in answer) came after; now the whole body shows when the value is past the cut, and **Show all** shows the rest otherwise. A JSON response is **Formatted** (one value per line, as in the HAR Explorer) — **As sent** shows it as recorded; selecting a value works in both.

#### Script Studio: the request details move

- The request details pop-up moves by its bar, as every Script Studio window does; it stays where you put it for the next request, and a double-click on the bar puts it back below the file bar.

#### Large screens: the recording view fills the width; request details a pop-up

- Script Studio's live recording view (Start recording) filled the window on a laptop but shrank to one column of three on a screen 2200 px wide or more (916 px of 2560); it now spans the width (BUG-154).
- A request's details open as a pop-up at every width. On screens 2400 px and wider they used to dock by themselves as a fourth panel, which looked like the pop-up was missing; **Dock** in their bar now chooses that (remembered).
- Paste & Detect, Add Custom Correlation and Server rename opened underneath the request details (Paste & Detect opens from their Dynamic values tab); they now open on top (BUG-155).
- The recording view's Fold all and Newest look like buttons.
- The screen review now checks a fourth width (3840 px), that a screen fills a wide window (the content reaching at least 3/4 of the width), the live recording view and a request's details.

#### Help and the guides brought up to date

- Help: correlation in step 2 is a table — tick, then Add n to the script (Apply & Regenerate is the Cards view); Paste & Detect and the second recording are under Can't find a value?; two FAQ answers no longer mention an Analyse button. The Script Studio, converter, getting-started, troubleshooting, Workload Modeller and technical guides describe the four steps, the correlation editor, values made in the browser and generated UUIDs, What the script contains, Plan the load, the seeded VuGen random values and the HAR bookmarks. Development rules: a page change passes the design audit and the screen review.

#### Buttons that look like buttons, pop-ups that close from outside

- Buttons with words always show a button's outline: the design system's ghost buttons (Collapse all, Copy URL, Rename, All / None, Reset, Clear all …) had no border and read as plain text; link-style buttons (a request's #2 GET link, View all tools, Not set up yet?) are underlined. In Script Studio's Correlate table the row actions are buttons (Open, Take out, Put back, Skip, Options) and In the script is a state, not a button.
- Every Script Studio pop-up closes with a click outside it (Test, a question, New transaction, every place a value is used), as the engine's pop-ups already did.
- Nothing is hidden behind a panel's sideways scroll: Correlate's row actions stack in narrower windows (Take out was out of sight at 1366 px), the step bar keeps step 4 in view, and the request details' tabs wrap to a second row (Dynamic values was out of sight).
- The screen review checks these on every screen from now on: a button that looks like text, a pop-up a click outside does not close (each pop-up it tested is listed), a control only reachable by scrolling a panel sideways — each check proved on a planted problem (`review.js --selftest`).

#### Every screen reviewed, control by control

- A review of every screen of every tool in a real browser — at 1100, 1280, 1366, 1920 and 2560 px, dark and light (210 screen checks): no control covered by another, no clipped text, every control named, keyboard focus visible on every control, no sideways scroll; the tool proves each check on planted problems first (`regression-tests/tools/audit/review.js --selftest`).
- Fixed on the way: Script Studio scrolled sideways by 28 px in narrow windows when a long notice was shown; past steps in Script Studio's narrow step bar had no name for screen readers; Script Studio's step 1 resize bars now take the keyboard (arrow keys, Enter puts the width back), as the editor, the converters and the HAR Explorer do.

#### The converters: every common sign-in is written (BUG-175), query strings right in DevWeb (BUG-177)

- Basic, API key (in a header or in the address) and Digest are written in both formats, for Postman, Bruno and JMeter: the request's own sign-in or the collection's. Basic is made when the request is sent, so the user and the password can come from a data file.
- An OAuth 2.0 token kept in the collection is sent by VuGen too. A kind the converter does not write for VuGen is said at the top of Action.
- DevWeb: encoded values in an address (`%20`, `+`) are no longer encoded twice; a query key given more than once is kept.

#### The converters: Bruno collections in every form (BUG-172 to BUG-174)

- Bruno `.bru` files, the Bruno JSON export and a zipped Bruno folder (`.bru` or YAML files) are read completely: headers, bodies of every kind, sign-in, scripts, values read after a response, variables, path variables. The scripts are the same as from the same collection in Postman.
- Sign-in, headers and scripts of the collection and of its folders are handed down to the requests.
- One environment in the folder or export is used; with several, choose the environment file.
- GraphQL requests (Postman and Bruno) are sent with their query and variables.

#### The converters: a top band on the start page; a click anywhere on a file box

- The start pages of Postman / Bruno and JMeter have the same top band as the other tools (name, one line, what goes in and what comes out).
- A click anywhere on a file box opens the file window, in the start page and in **Files**; the buttons stay for the keyboard.

#### The converters: path variables (BUG-171)

- `/orders/:id` is sent with the value of the path variable (Postman, Bruno YAML, Bruno JSON): a fixed value, or the variable it holds — so a value read from an earlier response reaches the address. Before, `:id` itself was sent, in both formats.
- A path variable without a value is listed under **Values** as needing one; type it there.
- Characters that would end the path (a space, `?`, `#`) are encoded, as Postman does. A collection without path variables gives the same script as before.

#### The converters: panels that hide and resize, a calmer top

- Postman / Bruno and JMeter, What the script contains: Servers, Requests and Files · Values can be hidden to a rail and resized (drag the bar between two, or its arrow keys; double-click puts it back) — remembered in the browser, the last panel shown always stays; the panels fill the window's height. Narrow windows stack them as before.
- One warning instead of two: the values nothing gives a value, with the servers among them named. The summary bar appears only when it has something to say (a change not applied, requests left out).

#### The converters: environment, values, thread groups and Plan the load

- Postman / Bruno: the settings strip shows the environment file with Choose / Change and Remove (the panel's own file box, kept in step); a new or removed environment is applied with Update the script.
- Values tab: Give a value / Change the value for a value with no value, an empty one, or one from the environment, collection or test plan — it goes where the script reads it (the collection's or test plan's own variable when it has one, else the environment); "Given here" marks it; Use the file's value takes it back.
- JMeter: each thread group's users, ramp-up, hold time and loops (setUp / tearDown named) under its name in the request list; the workload workbook (Include / Leave out) in the settings strip.
- Plan the load in Workload Modeller: hands the generated ZIP to the Workload Modeller in the portal (every script filled in, as if chosen there); the ZIP is then kept in the browser so Download goes on working; a used or expired link converts again first.
- Opening the same converter panel again (back from another tool) keeps its result; switching between Postman / Bruno and JMeter still clears it, as before.
- Nothing changes without a choice (converter golden harness: every ZIP and every request identical).

#### The converters: script settings and the values the requests send

- Postman / Bruno and JMeter, What the script contains: a settings strip — Script name (the .usr of every script, the upload metadata, the JMeter workload workbook and the ZIP's file name) and Think time (the form's own choice, kept in step both ways) — and Rename on a server whose parameter the script writes (checked as in Script Studio: not a name the script or a value already uses). Applied with Update the script; Undo changes puts them back; the choice is kept over later updates.
- Values tab beside Files: every variable the requests send or set, where its value comes from (set while it runs — by which request and extractor; environment, collection or test plan; a data file column; made by the tool; empty; no value), its value (hidden when the name looks secret) and the requests that send it (a click shows only them). Values nothing gives a value are named at the top.
- Nothing changes without a choice: converter golden harness — every ZIP and every request identical; the answers only gain preview fields.

#### The converters: choose what goes into the script

- Postman / Bruno and JMeter: in What the script contains, every server, folder / thread group and request has a tick. Untick what the script should leave out, then Update the script: the same files and options are converted again without those requests (the panel's own Convert, with the numbers of the requests left out — dropped right after reading the collection or test plan). The view (filter, folds, file shown) stays; left-out requests stay listed, struck through, so they can be put back. A JMeter thread group with every request left out gets no script.
- While a change is not applied, Download waits (a click points to Update the script); Undo changes and Put all back. When a kept request sends a value that only left-out requests set (a token, an id), a note names it and the requests — the script would send it empty.
- A conversion without a choice is exactly as before (converter golden harness: every ZIP and request identical; the answers only gain each request's `out`, `sets`, `uses`). The transactions after a left-out request are numbered on, with no gap.

#### The converters show what the script contains before the download

- Postman / Bruno and JMeter: after a conversion, What the script contains shows the servers the requests call (addresses resolved with the collection and environment variables; one that is still a variable with no value is flagged, one a script or an extractor sets while it runs is marked so), every request grouped by folder or thread group (filter by name or address, a click on a server shows only its requests) and the generated files with their code — the panel layout of Script Studio. Read-only: the ZIP is exactly as before (converter golden harness: every ZIP and request identical; the answers only gain `preview`).
- The download link works once and for 5 minutes: once used or expired, its button reads Convert again and converts the same files again.

#### Changed

- Documentation checked against the tools as they are now: README (sidebar groups, the tools' current features, CDP Recorder 0.3.0) and the local guides — the Recorder is part of Script Studio everywhere (feature catalogue, executive summary, architecture, code structure, developer, protocol and auth guides, deployment guide, diagrams), files read at once (no "Analyse & generate"), the collapse button at the top, the Workload Modeller in the catalogue and the index; the documentation site's coverage check gained the floating bar, Undo last mark, script ID, Leave out, the Workload Modeller and where the CDP Recorder keeps its setup.
- Sidebar: one line per tool (every row the same height; each tool's description shows when the pointer rests on it, in the open menu too), two groups — Create scripts, Plan & analyse — and Help & guides at the bottom beside the status line; the brand shows "PerfX Studio" only (its cut-off subtitle is gone). The top bar names the group "Plan & analyse".

- Home: seven tool cards (four then three on wide screens). Sidebar: new group "Plan". Help: Workload Modeller section, contents entry, tools table row and What's New line. Usage statistics and the admin reports know the tool `workload` (counted in scripts).

### Regression tools

- `converter/walk.js`: the converter page clicked through as a user would (both tools, every control). `converter/harness.js` now records the form fields the page sends; before, the list was always empty, so "the same request" was not checked.
- `audit/mock.js`: a mockup goes through the same checks as the real screens (the screen review and the design audit), plus: the main button on the screen without scrolling, cards and buttons that do not touch, no card cut off or covered by a floating bar (also at 1536 × 700, a 1920 screen at 125 %), and every item of an inventory on some screen.

### Results Analyser

#### One Export button, a lighter page, every control checked

- One **Export** button with every format (Excel, Word, PDF, HTML, the result data and the redacted result data): the header is one row again on a 1366 laptop (230 → 177 px high).
- Transactions: the SLA columns show once an SLA is set; **Set SLAs** opens a box beside each name (before: twelve empty boxes at the end of the table, off-screen on a laptop). Result and Apdex are added once an SLA is set. The boxes have names for screen readers.
- Insights: the tab says "5 high" (before "5", while the Overview said "All findings (18)"); the severity counts filter the list (click again for all).
- Charts: a row of the chart names jumps to each one; from 1600 px wide two charts stand side by side (the first and the tall ones full width).
- The explanations keep their text and "How to read it" beside a thin line instead of a coloured box. Buttons with words have an outline (Collapse all, None, Detected, Transactions …); "Show chart" is a link; the switches (Steady state / Full run, the metric) are announced as pressed buttons. A date field shows its focus on its calendar button too.
- The figures, tables, charts, findings and every export file are unchanged.
- Regression tools: `regression-tests/tools/analyser/` — `serve.js` (the page from any version) and `behave.js` (old page against new: every tab, the drawer, settings, SLA, window, charts, every export file, and the look of every kind of element); the design review now covers every Analyser tab, the drawer and the settings, and its focus check moves the focus to a spare element (blur() left a date field's calendar button focused).

### Converters

#### One list for all files

- The start page's three boxes are one list, "Your files". **Add files** (or a drop anywhere on the page) takes the collection, the environment and the certificates (JMeter: the test plan, CSV data files and certificates) all at once, in any order.
- Each file is read for what is inside it, not for its name or the order it came in, and says what it was read as (for example: Postman environment "Test" · 6 values). A **Use as** menu changes that.
- A file that is not used — a second environment or collection, a text file, a Java keystore, more than 10 certificates — stays in the list with the reason; before, it was left out without a word. Nothing is sent for it.
- Each kind not added yet keeps its own row with its file types, Needed / Optional and its own Choose file. The Files window after a conversion is the same list (the collection keeps its Change button).
- What is sent to the server is unchanged: the same fields and files, so the scripts are the same.

#### A new page for Postman / Bruno and JMeter

- The start page has three boxes for the files and one Convert button. Then one screen shows the script: domains, requests, values and code.
- Every choice — format, one script or several, think time, a request left out, a name, a value — changes the script at once (a conversion takes 20 to 200 ms). Undo and Redo; a failed update keeps the last script and every choice; Download always gives what is shown.
- Domains have their own panel. The parameter of every domain can be renamed, also a variable of the environment or collection, and its address changed.
- Values are in groups that fold; those that need one are typed in the list. A click on a request shows its code; the Request tab shows its headers, body, scripts and values.
- The script's name is the page's title: click it to rename. Each converter keeps its own files and script; Clear clears the open one, with Undo.
- The conversion limit is 600 per 5 minutes per address (60 before), as each choice is a conversion; updates are not counted as uses.
- README.md and ANALYSIS.md in the ZIP no longer hold folders of the server or values of the environment.

### Script generation

#### Converters: order, data files, content type

- The script keeps the order of the collection or test plan. Requests in a sub-folder (Postman / Bruno) or inside an If / Loop controller (JMeter, single script) ran after everything outside it.
- JMeter: an uploaded CSV file is found by every script that reads it, also when the test plan names it with a folder; per thread group it lies in each script folder.
- DevWeb: a JSON body without its own Content-Type is sent as JSON (it went out as form fields); form bodies get their Content-Type too.
- VuGen: multipart (form-data) bodies are written (they were left out); text and XML bodies, SOAP among them, keep their spaces and get their own content type.
- DevWeb: a JSON body under another JSON content type (application/vnd.api+json …) is sent as JSON; a multi-line text or XML body is sent exactly as it is.
- DevWeb: two requests with one name are two transactions.
- Counts: each value once, every thread group, also for Postman multi-script. A value the script makes itself is no longer listed as having no value. The answers hold no server folders.

#### Sign-in (NTLM, Kerberos, Basic)

##### Fixed

- Credentials reach a server on a port other than 80 / 443: the host in `web_set_user` / `load.setUserCredentials` is `host:port` there, and the host name alone on 80 / 443 (BUG-130). Checked on VuGen and DevWeb 26.3.
- VuGen NTLM scripts sign in as the script's user, not as the Windows account the engine runs under: `OverrideNTLMCreds` is no longer turned on (BUG-131).
- Converter VuGen scripts sign in with NTLM at all: `default.cfg` now has `WebRecorderVersion=10`, without which VuGen answered NTLM with Basic (BUG-132).

#### LoadRunner 26.3

##### Fixed

- DevWeb scripts from every tool now run when DevWeb 26.3 starts them directly: `rts.yml` has the new `network.ipVersion` setting, which 26.3 requires (BUG-129). Older engines ignore it.

##### Changed

- The Recorder and Script Studio write version 26.3 into the `.usr` file, as the converters already did.
- `DevWebSdk.d.ts` in every tool is the 26.3 file; only its comments changed.
- One `DevWebSdk.d.ts` for the whole project, `src/web/public/DevWebSdk.d.ts`: the converters copy it from there instead of the project root, and the Recorder fetches it from the server like Script Studio instead of carrying its own copy. The copy in the project root is no longer used.
- The Recorder and Script Studio show a warning when `DevWebSdk.d.ts` cannot be loaded; before, Script Studio left it out of the ZIP without a word. The rest of the ZIP is written as before.

##### Added

- `vugen-reference/`: the VuGen 26.3 project templates for both protocols, a compare tool for the next version (`node vugen-reference/compare.js <old> <new>`), and a test that checks every tool against them.

## Released versions

### v2.11.0 — 2026-11-06

#### Log file, clean-up and generic documents

##### Added

- The application now keeps its own log, `logs/perfx-YYYY-MM-DD.log`, written straight to disk: every message, start and exit of the process, crashes with the full error, and every 5xx response (never the query string). Files are kept 14 days; `PERFX_LOG_DIR` overrides the folder. `web.config` is unchanged (BUG-128).
- `DEVELOPMENT-RULES.md`: one short page of working rules, replacing three generic process documents.
- `regression-tests/tools/`: the old-against-new comparison tools are now kept with the project.

##### Changed

- `npm start` now starts the portal; before, it exited at once without starting anything.
- Safe dependency updates through `npm audit fix`.
- Documents, comments and tests use generic wording, with no company, host, user or repository details.
- Older bug history moved to `BUGS-ARCHIVE.md`.

##### Removed

- Docker support (`Dockerfile`, `.dockerignore`, `.gitlab-ci.yml`): not used, and the image no longer matched the application.
- `install.bat`, `install.ps1`, `install.sh`: out of date, and the PowerShell one could not run.
- `dpop-service.js`: not used by any generator.
- `npm run lint` and `npm run build`: they could not run, as the project has no ESLint configuration.
- The finished recorder plan and the one-time project set-up prompts left the repository.

#### Portal and user interface

##### Fixed — Privacy wording matches what the converters do

- Help, Home and the converter pages said uploaded files are never written to disk. In fact collection, environment, JMX, CSV and certificate files are in the server's temporary folder while a conversion runs, and deleted when it ends, whether it succeeds or fails. Generated scripts are never written to disk. The wording now says so. What the server does has not changed.

##### Fixed — Admin report: "all six tools" (BUG-124)

- The Uses card still said five.

##### Fixed — Home page: HAR Explorer card, tool icons as in the sidebar (BUG-121)

- Quick actions now list all six tools — the HAR Explorer card was missing — laid out evenly at every width.
- Script Studio and Postman / Bruno had each other's icon on the Home page; they now match the sidebar.

##### Changed — Help & guides brought up to date with every tool

- Quick Start: five paths — the Recorder path now uses Start recording, the correlation path adds the HAR Explorer, and
  a new path for the Results Analyser; the five cards share one row on a wide screen.
- Overview: six tools and the CDP Recorder; which tools upload a file (only the converters) and which read it in the
  browser.
- Recorder: three ways to record (Start recording, the CDP Recorder on its own, Bookmarks + DevTools — the retired
  browser-extension wording is gone); the step-by-step uses today's buttons (format dialog, Select mode, Create
  transaction, Script preview, Download project ZIP, Correlate in Script Studio).
- Script Studio: the HAR Explorer for a value the Advisor missed. Output formats, Capabilities (page resources, noise
  left out, LRE raw results as an input), Privacy (which tools upload, what the CDP Recorder sends, usage figures),
  Glossary (CDP Recorder, server parameter, steady state, pacing / think time, raw results), What's New (latest
  highlights) and the FAQ (which tool, "The CDP Recorder did not start", administrator rights, percentiles vs LRE
  Analysis, DPoP in VuGen) updated.

##### Changed — Recorder: "How to record your journey" folds to the side

- On a wide window (1200 px and more), folding "How to record your journey" now gives its space back: the recording
  card takes the full width and the guide becomes a slim rail at the right edge with its name; click it (or Enter) to
  open it again. The page remembers which way you left it. Narrower windows are unchanged.

##### Changed — Start recording: clearer set-up steps

- Where to extract the CDP Recorder: "not inside your user profile folder (such as Downloads, Desktop or Documents)"
  instead of "not Downloads or a temporary folder" — in the Start recording window, the Recorder page, Help, the ZIP's
  read-me and the user guide.
- The set-up steps say that the first double-click opens a toolbar and a browser window with nothing to record in them,
  and that Try again is followed by Allow on the toolbar (asked once). "Next time": if Start recording says the
  recorder did not start, start `cdp-recorder.exe` yourself first.

##### Added — HAR Explorer: Domains filter

- The request list's filters get a **Domains** button: every server in the recording, most requests first, with how
  many requests it has and how many the script leaves out. Tick or untick a server, **Only** shows just that one,
  **All** / **None**, a box to find a server; the button says what is shown ("All domains", "21 of 22 domains", or the
  one server). It works together with the address box, the type buttons and "Show left-out requests", and resets when
  another file is opened. Proof: a 403-request recording with 22 servers — Only, None, All, untick, find, Escape and a
  click elsewhere close the list; design audit in both themes.

##### Added — Start recording in Script Studio (step 4 of 4)

- Script Studio's recordings card gets "Record a new journey → Start recording": the same window and live view as the
  Recorder. The recording loads as Recording 1; once Recording 1 is loaded, the next one loads as Recording 2 — record
  the same journey twice with different data for diff mode. Format, filters and Analyse stay as they are.
- The window and the live view are one shared piece (`portal/record-live.js` + `record-live.css`) used by both pages;
  the Recorder looks and works as before (same checks, screenshots compared). Help → Script Studio describes it.
- Proof: two recordings from Studio through the real CDP Recorder (pop-up and new tab included) land in Recording 1
  and 2, diff mode, Analyse runs; design audit in both themes; Studio's output for the test files and real recordings
  unchanged.

##### Added — Start recording: Help, quick search, the ZIP's read-me (step 3 of 4)

- Help → Recorder: a "Step-by-step (Start recording — CDP Recorder)" section (one-time set-up, the two windows as with
  VuGen, transactions on the toolbar or the page, Stop and save to Downloads), a line about it beside Option A, and one
  in Quick start Path C. Nothing removed (word-level check against the previous Help).
- Quick search: "Start recording" opens the Recorder and its Start recording window; "Get CDP Recorder" says to
  double-click it once.
- The README inside cdp-recorder.zip: set up once, record from PerfX Studio, or start it yourself.
- The CDP Recorder user guide (built from `cdp-recorder/recorder/scripts/user-guide.template.html`): set up once,
  "Record from PerfX Studio" with screenshots of the Recorder and Script Studio, Quit saves, new troubleshooting rows;
  starting it yourself is kept as its own section.

##### Added — Start recording on the Recorder page (step 2 of 4)

- The Recorder's start page gets a "Record in a browser" card above the drop zone: **Start recording** asks for the
  application address (recent ones offered), Edge or Chrome (only those installed), a private window (InPrivate /
  Incognito, on by default — the login is recorded too), and optionally a recording name and a first transaction.
  The CDP Recorder on the computer opens the browser and its floating toolbar; when it is not running, the page starts
  it through its link (the browser asks once) and shows the one-time set-up steps if nothing answers.
- While recording, the page shows the requests as they happen, grouped by transaction — the current one open, earlier
  ones folded; images, style sheets, scripts and fonts folded into one line per transaction, background calls likewise;
  find in addresses; pop-ups and new tabs marked "window 2", "window 3"; the list follows the newest request and pauses
  when you scroll up. Transactions can be started and ended on the page or on the toolbar.
- **Stop and save** (or Stop on the toolbar): the recording is saved to Downloads and opens in the Recorder through the
  same path as a dropped file — format question, then the workspace. A page reloaded during a recording shows it again.
- The status card says when the CDP Recorder is ready, and when a newer version is on the server. "How to record your
  journey" describes the one-time set-up and the new way; double-clicking cdp-recorder.exe is still described.
- Proof: a recording from the page through the real CDP Recorder (pop-up and new tab included) opens in the workspace
  with its transactions; the Recorder's output for 15 real recordings and 99 test files is unchanged; design audit
  (fonts, weights, contrast) of the start page, the window and the live view in both themes; phone width.

##### Added — HAR Explorer

- A new tool under Create scripts, between Recorder and Script Studio: the "investigate" step of correlation —
  where every dynamic value comes from and where it goes. Step 1: the page (header band, start page), its address
  (…/converter/har-explorer, shown inside the portal only), the sidebar entry and its colour. Home is unchanged.
- Steps 2–3: open a .har file (read in the browser, nothing uploaded) and see every request, grouped by transaction
  exactly as the Recorder groups them (bookmark START / END, CDP Recorder pages, a missing START repaired the same
  way) with the Recorder's left-out requests folded per transaction; filter by address and type; click a request for
  Headers, Payload (query, form, JSON), Response, Preview, Cookies and Timing; Hide secrets; Copy URL / cURL.
  A 40 MB recording with 20,000 requests opens in under a second (only the rows on screen are drawn).
- Step 4, Find a value: type a value, pick a suggestion, or select it in any request — the Explorer shows where the
  server first sent it, every request in the script that sends it back (also URL-encoded, JSON-escaped, Base64 or as
  HTML entities), and what to do: correlate it, nothing to do (cookies only, a followed redirect, only sent to
  left-out requests), a parameter (typed), generate it (made by the browser), or "its source is not in this
  recording" (earlier responses without a body). The value is marked in every request. Suggestions: Script Studio's
  own findings (marked Studio) and the values Studio does not find by itself — on the WebTours sample `userSession`.
  The search runs in the background; Studio's analysis in a second worker, so a 20,000-request file never waits.
  The page preview no longer loads images or styles from the recorded site (nothing leaves the PC).
- Step 5, Correlate this: for a value to correlate, the extractor Script Studio would write — VuGen Web HTTP/HTML or
  DevWeb, made by Studio's own code writers (JSON field, HTML field, header, cookie, or left / right boundaries that
  capture exactly the value as the first match), the parameter name, the requests that use it, and warnings (sent
  URL-encoded, a long boundary for a field listed more than once). "Add to Script Studio", then "Continue in Script
  Studio": Studio opens the same file in the format chosen here, analyses it and applies the correlations, marked
  "From HAR Explorer" — with the uses the Explorer found (Studio's own search misses URL-encoded form values).
  Proof: the WebTours sample, `userSession` + `outboundFlight` added here, replayed in the real VuGen and DevWeb
  engines through the test proxy — both values captured and sent back.
- Step 6: a Help section (Tools → HAR Explorer — the steps, every answer Find a value gives, and the hand-over to
  Script Studio; "How it works" on the page opens it; a row in the Overview table), quick search finds it, and the
  usage statistics count it (tool "HAR Explorer": one record per opened file — file name, size, number of requests;
  never the recording) in the admin dashboard and its Excel / Word reports.
- With nothing added, the button says "Open in Script Studio" (Studio opens the file; you click Analyse there) and Studio
  says where the file came from; "Its source is not in this recording" explains why there is nothing to correlate.
- Fixed BUG-112: servers renamed in the Recorder now reach Script Studio ("Correlate in Script Studio").
- Fixed BUG-113: Script Studio starts a transaction whose START bookmark is missing from the recording (it ended it
  without starting it — VuGen "Failed to end Transaction"), the same way as the Recorder. The HAR Explorer hands
  requests to Studio by Studio's request id, so correlations land on the right request also when Studio inserts
  transaction markers.
- The Recorder's repair of an END bookmark without its START moved, unchanged, into the shared engine file so both
  tools use the same code (Recorder output byte for byte the same).

##### Changed — Every tool in the Home page's look

- Cross-check of every page (measured, both themes, 1366–2560): the header band is identical on every tool — title
  28px, tagline 17px, the picture panel in the same place, the note card one width, 22px to the first card; Home's
  welcome text starts on the same line as the cards on wide screens. Labels in sentence case (converter result,
  buttons, How it works, Studio's Start over / Recording warning / Download both) and one spelling: Analyse
  (Studio's button, the converter steps, three Help mentions). Generated scripts unchanged (only these labels differ
  in the golden harnesses).

- A shared header band for every tool page (in the design system): soft blue across the page, the tool's icon,
  a large title, one line about the tool, and a three-step picture (e.g. Browser recording → Recorder → VuGen / DevWeb
  script) with a handwritten note. On a phone it becomes a card. Final layout (as agreed on Script Studio): tool name
  with its tagline, a short lead, the picture in its own soft panel, the note in a tilted card at the far right.
- Every tool page now has it: Recorder ("Recorder — Turn a browser recording into a LoadRunner script"), Script
  Studio, Postman / Bruno ("Turn an API collection into a load test script"), JMeter ("Move a JMeter test plan to
  LoadRunner"), Results Analyser ("Analyse a LoadRunner Enterprise run") and Help (title and intro unchanged; the
  picture shows Quick start → Tool guides → Reference & FAQ, the note "Press / to search any time").
- Converters: step numbers in the tool's colour, stronger step titles, tinted drop areas. Results Analyser: tinted
  drop area, stronger headings. Output unchanged — converter golden harness (the only differences are the server
  names by role from the script-layout change), Help text capture (every word kept, 13/13 jumps), design audit clean.
- Recorder: the header band; a larger, tinted drop area; step numbers in the Recorder's colour; in the workspace the
  file bar in the band style and stronger pane titles. Nothing else changed — the generated scripts are byte for byte
  the same on every recording checked; design audit clean in both themes.
- Script Studio: the header band ("Script Studio — Turn a recording into a script that replays for many users";
  HAR recording → Analyse & Correlate → VuGen script in a soft panel, the note in a tilted card) and a four-step bar
  along the bottom of the band — Add recordings, Configure,
  Analyse, Download — that follows where you are (current step highlighted, finished steps ticked; on the results
  screen it sits at the top). Display only: it changes nothing. Tinted drop areas, stronger headings, sentence-case
  titles. Generated scripts byte for byte the same (Studio golden harness, real and synthetic recordings).
- NetLog (chrome://net-export/) is no longer offered: the Recorder and Script Studio drop areas, steps, file boxes,
  drop hints and Help talk about .har files only. (A NetLog file still loads if someone has one; its own notes remain.)
- Recorder: the request list no longer shrinks to a sliver on smaller or zoomed screens (BUG-110); slim scrollbars
  without arrow buttons everywhere (the panes' rounded corners cut the arrows off).

##### Changed — A new Home page

- Clients and colleagues found the Home page heavy and tutorial-like. The new Home follows the design the team chose:
  - **Welcome** band across the page — "Welcome to PerfX Studio", "Turn real-world performance scenarios into
    actionable insights", *Get started* and *Which tool do I need?*, and a picture of what goes in (browser recording,
    Postman / Bruno, JMeter test plan, LRE results) and what comes out (VuGen script, performance insights, reports).
  - **Quick actions** — the five tools as cards (Open Recorder, Open Converter, Open JMeter Converter, Open Script
    Studio, Open Results Analyser); the whole card opens the tool; *View all tools* opens Help.
  - **Your workflow** — record → correlate → run in LRE → analyse, each with its tool, plus a line to the converters.
  - **Need help?** — Quick Start, Documentation, FAQ, and the privacy note "Your files are never stored".
- Removed: the long explanations (they stay in Help & guides), the "Which tool" accordion and the CDP Recorder card
  (its download is on the Recorder page and in quick search, its live state in the sidebar).
- Layout follows the window: 5 cards in a row on a laptop and wider, 3 + 2 on a tablet, one column on a phone; the
  picture shows from laptop width. Design audit clean in both themes; every button checked.

##### Added — usage statistics for the Recorder and the Results Analyser; a clearer admin report

- The Recorder (one event per recording turned into a script) and the Results Analyser (one event per analysis, and
  failures: a folder without RawData.eve, an analysis that fails, is cancelled, or whose page is closed
  before it finishes) now record usage, like the other tools. Only file name, size, counts,
  format and duration are sent — never the recording or the results. Before, only the converters and Script Studio did.
- Admin report rethought: key figures (uses, machines, success rate, problems, most used tool); uses per day stacked by
  tool; one Tools table (uses, share, machines, success, problems, average time, DevWeb / VuGen) replacing three charts;
  Who uses it (machine, IP address, tools, success, last seen) replacing the machines table; Problems grouped by cause. The
  results doughnut (it repeated the key figures) is gone. Excel, Word and CSV follow.


##### Changed — admin usage analytics and its reports in the v4 design

- The admin dashboard and sign-in page use the portal's design system: same palette, light / dark toggle shared
  with the portal, line icons instead of emoji, sentence case, full width; charts follow the theme; the heatmap is
  days × hours; machines and files side by side; the event log scrolls inside its card. Every route, filter and
  export is unchanged. "AI-generated insights" is now "Insights" (they are worked out from the figures).
- Excel report: brand-coloured headers, real number / percentage formats, filters and frozen headers on every
  table, a new Protocols sheet. Word report: title block with key-figure tiles, real bullet lists, clean tables
  with right-aligned numbers, page numbers. Every figure is the same as before; the CSV is unchanged.


##### Changed — Help & guides: one section at a time

- Help shows one section at a time, open, like a documentation site: chosen in the sidebar list, "On this page",
  any Help link or quick search, with Previous / Next below it and its group above it. The last section read is
  remembered. Searching lists every matching section; clearing the search returns to the section being read.
- Replaces "every section expanded" and the two-column layout very wide screens got (sections out of reading
  order). Expand all / Collapse all are no longer needed and are hidden. Every word of Help is unchanged.
- File inputs no longer show the browser's "No file chosen" tooltip.

##### Added — quick search, drop a file anywhere, remembered options

- **Quick search** (Ctrl+K / ⌘K, or Search in the top bar, also while a tool page has the focus): finds any tool,
  Help section (including the text inside it), FAQ question, and the theme / menu / CDP Recorder actions;
  keyboard only (arrows, Enter, Escape). The list is read from the page, so it never goes out of date.
- **Drop a file anywhere** on the converter, Recorder and Script Studio pages: it goes to the right box (Postman:
  collection, then environment, certificates; JMeter: .jmx, .csv, certificates; Studio: the first free recording
  slot). A file dropped outside a box no longer makes the browser open it in place of the app.
- **Last-used options are remembered** per browser: converter protocol, script mode, think time, log level,
  Advanced switches and the JMeter options; the Recorder's script format; Script Studio's output format.
  A fresh browser still gets the usual defaults.

##### Fixed — Help: Results Analyser section brought up to date (BUG-084)

- Sidebar name, the six report tabs (no Validation tab), Excel 10 sheets, the HTML export, where the self-checks
  are now, and the command-line example path (its backslashes had been lost).

##### Changed — Portal redesign v4: one design system for every page

- New shared design system `portal/ds.css`, loaded by the portal and by the Recorder, Script Studio and Results
  Analyser pages: one neutral palette for both themes, one brand blue for actions (tool colours only on icons),
  sentence-case labels, shared buttons, cards, tiles, chips, fields, tabs, panels, tables, code views, drop zones
  and scroll bars. Every text colour is at least 4.5:1 in both themes.
- Every page uses the full width beside the sidebar (no centred column); start pages of the Recorder, Script
  Studio and the Results Analyser use two columns.
- Sidebar and Home follow how the tools are used: Recorder, Script Studio, Postman / Bruno, JMeter, then the
  Results Analyser. Home is grouped like the sidebar (Create scripts · Analyse results) with every card's
  description, "You need / You get" and feature list kept.
- Help opens with every section expanded; the duplicated page title is kept for screen readers only.
- Script Studio's script preview is coloured like the Recorder's. Both previews are built from text nodes, so
  Copy gives the exact script (Windows line endings were lost before when the preview was coloured).
- A client-specific machine name in Help and Home replaced by general wording ("virtual desktops").
- Generated output unchanged: converter, Recorder and Script Studio golden harnesses identical.

##### Changed — Portal redesign, round 2: use the window, one section at a time

- Each section was reviewed twice by a quality reviewer and a design reviewer; every tool's output is unchanged (golden harnesses identical).
- Help & guides: the section list lives in the left sidebar under "Help & guides" (fold by clicking it
  again, remembered) and the page uses the full width. One sticky search bar (search, "On this page" when
  the sidebar can't show the list, Expand / Collapse all); jumps land just below it. Line icons in each
  tool's colour, group headings, larger text, glossary as a two-column list, tables with row lines,
  Quick Start paths 4 / 2×2 / 1 by width, search keeps its place and shows the first result. Wording
  corrected: "Privacy & Security" (was "Technology & Privacy"), Quick Start path C mentions the CDP
  Recorder, the overview lists the Results Analyser. Every other Help word unchanged.
- Script Studio: the script preview is as tall as the window (was a fixed 520px box) and stays beside the
  review while it scrolls; "Script" only view fills the window with one scrollbar; always-visible code
  scrollbars; shorter summary tiles with line icons, download beside them on wide screens; one violet
  download button; Review / Script as one switch; calmer advisor cards, no text under 12px.
- Postman / Bruno and JMeter converters: up to 1440px wide, two columns from laptop width — steps 1–2 on
  the left, options + Convert on the right and always in view (Advanced settings below Convert); the .jmx
  box no longer stretches; compact upload boxes; line icons instead of emoji in the Convert button and
  file tags (same words); focus returns to Convert after Try Again / Convert Another; remove buttons
  named after their file.
- Recorder: start page 1440px wide; workspace file bar, filters and download bar each one line on
  laptops, so the request list and preview are taller (316 → 406px at 1366×768) and the list wider;
  no sideways scroll on phones; dialogs keep keyboard focus; tabs answer arrow keys; long names readable
  in full; "left out" rows and several labels now reach 4.5:1 contrast.
- Home: up to 1440px wide; layout follows the space beside the sidebar; shorter hero; "You need / You
  get" without nested boxes; card buttons line up; "Which tool do I need?" in two columns on wide pages;
  hero jumps land below the top bar; visible focus on the flow steps.
- Portal: sidebar fades at its edge when it scrolls; drawer closes when the window widens; favicon.
- Design rules everywhere: weights 400 / 600 / 700 only, text contrast ≥ 4.5:1, radius 16 / 12 / 10.

##### Changed — Design audit across every section (fonts, colours, shapes)

- Measured with Playwright on every section and tool, both themes: one text font and one code font everywhere,
  font weights 400 / 600 / 700 only (750 / 850 / 900 and bold-inside-bold rendered as blocky Segoe UI Black; buttons
  in Help and Studio fell back to Arial), text contrast ≥ 4.5:1 everywhere (sidebar and top-bar labels, Home buttons
  and tags, result numbers, Studio inspector, Help badges, Analyser status colours), one dark navy background for
  every tool, one shape scale (cards 16px, tiles 12px, buttons 10px). No page errors, no external requests.

##### Added — Portal redesign, step 5: Help & guides

- Search: type any word (or press "/") — only the sections and FAQ answers containing every word stay, open,
  with the words marked; Escape clears. Expand all / Collapse all.
- Two columns on wide screens: a contents list (Getting Started · Tools · Capabilities · Reference) that
  shows where you are, beside the sections; the "On this page" menu remains on narrow screens.
- Every word kept except navigation that described the old top bar (now the sidebar): Quick Start paths A–D,
  Postman / Bruno and JMeter step 1, Recorder ("Open Recorder in the sidebar and follow the Bookmarks +
  DevTools instructions"), Script Studio step 1. Checked word by word against the previous Help.
- Fixed BUG-079 / BUG-080. Markup moved to views/partials/help.ejs; portal/help.{css,js}.

##### Added — Portal redesign, step 4: Postman / Bruno and JMeter converters

- Same steps, new look: each converter opens with one sentence on what you upload and get, then 1 protocol
  (radio cards with a check, keyboard-selectable), 2 files (drop zones with clear loaded / drag states), 3
  options (segmented controls), Advanced settings, and one solid convert button in the protocol's colour.
  Icons replace the emoji; "How it works" can be folded away (remembered); results scroll in below the top
  bar. Text contrast ≥ 4.5:1 in both themes; works down to phone width.
- Markup moved out of index.ejs into views/partials/converter.ejs (every id, handler and help text kept);
  styles portal/converter.css (scoped to the converter), behaviour portal/converter.js.
- Same output: a golden harness drove 69 conversions (6 Postman / Bruno inputs × protocol × mode, every
  option and advanced switch, certificates, 3 JMX plans × protocol × mode × Workload Excel, CSV / certs,
  error cases) — the requests sent, server answers and ZIP contents are identical to before.
  tests/unit/converterPageParity.test.js keeps ids, handlers and help text in step.
- Independent validation (nothing missing, no behaviour regressed) — its findings fixed: option buttons wrap
  instead of spilling out at narrow widths, protocol icons / step numbers / tags / certificate chips reach
  4.5:1, protocol cards are one radio group (arrow keys), Advanced settings announces open / closed, one focus
  ring everywhere. Converter bugs fixed: BUG-077 (stale JMeter lists on a Postman result), BUG-078 (cert zone
  stayed green after Clear).

##### Added — Portal redesign, step 3: new Script Studio page

- Start page: a short intro, then two cards — 1 HAR recordings (drop zones, "One recording or two?"
  explains pattern vs diff mode), 2 output format, mode and Analyze; 3 request filters beside them.
- Results: summary row, then two columns — review (Correlation Advisor, correlation and parameter
  details) and the script preview with downloads, which stays in view while you scroll. "Review" and
  "Script" hide either column (one always stays; remembered). While the background-request review is
  pending only its table shows (no empty stats / "Loading…" preview). Escape closes the dialogs.
- Inside the portal: no second header or Clear; the portal's theme and Clear apply.
- Live at /studio (the portal's Script Studio). Downloads sit in their own bar, always visible. Independent
  validation (99 features, none missing) — its findings fixed: contrast ≥ 4.5:1 on advisor buttons, chips and
  labels; advisor cards never cut off and a skipped card can be restored; dialogs take focus, keep Tab inside
  and give it back; filter chips, code tabs and panel headers work with the keyboard; long stats wrap.
- Studio bugs fixed (BUG-072..075): a file that is not a recording is refused with a clear message and damaged
  entries are skipped with a warning (was a raw "Cannot read properties of undefined"); a new analysis starts
  clean, so old scripts can't be downloaded while background-request decisions are pending; the warning colour
  and "remove recording" no longer keep old results.
- Same scripts: Studio.html loads the classic scripts unchanged, in the same order, plus the classic
  stylesheet under portal/studio.css. A golden-output harness (60 runs, 29 steps, 9 edge checks)
  shows scripts, correlations, advisor, parameters, messages and ZIP contents identical to the
  classic page. tests/unit/studioPageParity.test.js keeps scripts, ids, handlers and help text in step.

##### Added — Portal redesign, step 2: new Recorder page

- The Recorder (HAR / NetLog → VuGen Web HTTP/HTML or DevWeb script) has a new page in the portal
  design: start page with the 4 steps, a large drop zone and the two ways to record as tabs (all
  instruction text kept word for word, can be folded away); after loading, a workspace with a summary
  bar (file, requests in the script, transactions, format, authentication), filters, and three panes
  (domains · requests grouped by transaction · script preview) above a download bar.
- Hide / show what you don't need: the domain list, the request list, the script preview (one of the
  last two always stays), the filter bar (folds to one
  line), the static-assets help and the recording instructions — remembered per browser. Panes can be
  resized; the workspace fits the window and works down to phone width.
- Every faded request says why it is left out (static asset, analytics, OPTIONS, domain or type off,
  WebSocket, security report); redirects followed automatically and resources added to their page step
  are marked. The script preview is colour-coded.
- Transactions: Rename and Ungroup (with Undo); manual transactions survive a format change; invalid
  names are shown in the dialog. "Correlate in Script Studio →" opens Studio with the same file loaded.
- Errors (wrong file, unreadable JSON, not a HAR, empty NetLog, damaged entries) are explained on the
  start page; a progress overlay shows while large files are read. Fixes BUG-067..070.
- Independent validation of the real page (all 151 features of the old page present) found issues in
  the first build, now fixed: choosing another file and cancelling no longer changes the open recording
  (a "still open — back to it" bar replaces the button inside the drop zone); Escape leaves Select mode
  anywhere; Create refuses a duplicate transaction name, like Rename; requests can be selected with the
  keyboard; focus returns to where you were after dialogs and domain switches; Undo is cleared by Clear,
  a new file or a format change; contrast raised to at least 4.5:1 (grey text, green buttons, step
  numbers). Large recordings: a progress overlay while the script is built or filters change, and the
  list shows the first 1,500 requests with "Show all" (the script always has every request) — 20,000
  requests now build in about 3 s instead of a 7 s blank freeze. /tools/recorder and /tools/studio
  redirect (BUG-071).
- Same engine: the page loads the classic engine files unchanged and keeps every function name and the
  shared state. A golden-output harness compared it with the classic page — scripts, ZIP contents,
  state and messages are byte-identical for 19 recordings × 3 formats plus 14 filter / transaction
  steps. tests/unit/recorderCoreParity.test.js keeps the copied engine functions identical.
- Sharper text across the portal, Script Studio and the 404 page: weight 800 has no Segoe UI face, so
  Windows drew Segoe UI Black (blocky letters) — headings now use the real Bold. Dialogs are solid,
  with no blur behind them.
- Code: src/web/public/Recorder.html, portal/recorder{.css,-ui.js,-core.js}. /recorder now serves the
  new page; the classic page stays at /recorder-classic as a fallback.

##### Added — Portal redesign, step 1: sidebar shell and new Home

- Collapsible left sidebar replaces the top tab bar: Home · Create scripts (Postman / Bruno, JMeter,
  Recorder, Script Studio) · Analyse (Results Analyser) · Learn (Help). Collapses to an icon rail with
  tooltips (remembered, Ctrl+B); slide-in drawer below 900 px. CDP Recorder "Running" badge.
- Top bar with the page title, "How it works" (opens that tool's Help section), Clear and theme.
- The address bar never changes: every page stays at …/converter, as before (also under IIS). An old
  #/record-style link opens its page once and the address is put back. Sidebar items are buttons.
- Home: a click anywhere on a tool card opens that tool (the card button stays the keyboard target).
- New Home, task-based for non-technical users: "What would you like to do?" cards (what you need /
  what you get / what is included), how the tools fit together, CDP Recorder card with live state and
  setup steps, "Which tool do I need?" (now also covers LRE results), good-to-know facts. All content
  from the previous Home is kept.
- Code: src/web/views/partials/{shell,home}.ejs, src/web/public/portal/{shell,home}.{css,js};
  index.ejs is 246 lines shorter. No build step, no new dependencies, no CDN requests.

##### Changed — One address for the whole app

- Only …/converter/ is ever shown. Recorder, Script Studio and Results Analyser pages opened on their own in a
  browser tab send the user to …/converter/ with that tool open (public/portal/frame-guard.js). The temporary
  /recorder-next, /recorder-classic, /studio-next and /studio-classic routes are removed; /tools/* go to the portal.

##### Changed — Portal polish across tools (visual only)

- Postman / Bruno and JMeter: inside the portal the converter banner and its own tab bar are hidden (the
  sidebar and top bar do that job); each form starts with one sentence saying what you upload and get.
- Script Studio inside the portal: its own header (title, badge, Clear) is hidden — the portal top bar and
  Clear replace it — and dark mode uses the portal navy. Help: the "On this page" bar sits under the top
  bar and a jumped-to section is never hidden beneath it. View-transition errors on fast clicks fixed.
- Checked side by side with the committed version (same clicks and files on both): converter ZIPs for
  Postman DevWeb, Postman Web HTTP/HTML and JMeter are identical apart from timestamps / temp paths.

##### Fixed — Help section accordion now single-open

Expanding a Help topic (e.g. "Converter") no longer leaves previously expanded topics open —
only one section stays expanded at a time, matching standard accordion behavior. Applies to
both clicking a section header and jumping via the "On this page" dropdown.

Files changed: `src/web/views/index.ejs` (`haccToggle()`, `haccJump()`)

#### Performance

##### Performance — DPoP EC key resolution now cached (DevWeb)

Same redundant-parsing pattern as the JWT fix below, found while re-checking JWT/DPoP code
for other performance issues — and worse in practice, since a DPoP proof is generated once
per HTTP request rather than once per ~9-minute JWT refresh.

`getDpopProof()` in `dpop-helper.js` re-ran `JSON.parse()` + validation +
`crypto.createPrivateKey()` on every single call, even though the EC key never changes after
the first call in a Vuser session. Checked the VuGen equivalent (`lre-utils.dat`/`.js`
`generateDpopProof()`/`initDpopKey()`) and confirmed it was already correct — the key is
resolved once in `vuser_init()` and reused via a module-level cache, so no VuGen change was
needed. Also fixed the identical pattern in `dpop-service.js`'s `/dpop/vuser` endpoint (a
standalone optional helper — confirmed via grep to not be wired into any generator, fixed
for consistency anyway).

Fix: added a cache keyed by the exact raw JWK JSON string in both files
(`_dpopKeyCache` / `vuserKeyCache`, both `Map`), mirroring the JWT fix's approach. Every
existing validation branch and side effect (`console.log` messages, `load.global.dpop_jwk`
writes) is preserved exactly on the cache-miss path.

Verified with 8 new tests (`tests/unit/dpopHelperKeyCache.test.js`) that independently verify
every produced DPoP proof's ES256 signature via Node's own `crypto.verify()`
(`dsaEncoding: 'ieee-p1363'` for the raw R||S format RFC 7515 requires), covering the
empty/string/object/invalid-JWK branches, plus spies on `crypto.createPrivateKey` proving the
cache is hit/bypassed correctly. All 183 unit tests pass (was 175 after the JWT fix below).

Files changed: `dpop-helper.js`, `dpop-service.js`,
`tests/unit/dpopHelperKeyCache.test.js` (new)

##### Performance — JWT signing key parsing now cached (DevWeb + VuGen)

JWT generation re-parsed the same unchanging private key from scratch on every call instead
of reusing the already-resolved key — pure wasted CPU on a long-running load test, no
functional bug (reported by a user reviewing generated script performance).

DevWeb (`jwt-helper.js`): `generateJWT()` called `normalisePem()` + `resolveSignKey()`
(→ `crypto.createPrivateKey()`) every time, even though `getJwtToken()`'s own 9-minute
expiry gate means the same key text gets re-processed on every refresh across a multi-hour
run. VuGen (`lre-utils.dat` / `lre-utils.js`): `createJWT()` / `createJWTFromMap()` re-ran
the full PEM → DER → BigInteger parse (`_parseRsaKey`) every call — `createJWTFromMap`
(per-request JWTs) has no caller-side expiry gate at all, so it could re-parse the identical
secret once per request.

Fix: added a small cache keyed by the exact raw key/secret string — `getCachedSignKey()`
(a `Map`) in `jwt-helper.js`, and `_getRsaKey()` (a plain object — the file is ES3-only) in
`lre-utils.dat`/`lre-utils.js`. Keying by the raw string means a script signing with more
than one distinct secret still gets its own correct cache entry.

Verified with 10 new tests (`tests/unit/jwtHelperKeyCache.test.js`,
`tests/unit/lreUtilsRsaKeyCache.test.js`) that independently verify every produced JWT
signature against the matching RSA public key via Node's own `crypto.verify()` (PKCS#8,
PKCS#1, and HTML-entity-corrupted PEM inputs all covered), and confirm the cache is hit on
a repeat call with the same key but correctly bypassed for a different one. All 175 unit
tests pass (was 165).

Files changed: `jwt-helper.js`, `lre-utils.dat`, `lre-utils.js`,
`tests/unit/jwtHelperKeyCache.test.js` (new), `tests/unit/lreUtilsRsaKeyCache.test.js` (new)

#### Results Analyser

##### Changed — Workload tab: a side panel per load generator, no per-VUser list, N/A for the Controller

- The "VUsers — when each one ran, and what it completed" section (one row per virtual user) is removed from the page
  and the Excel Workload Model sheet — users found it confusing. The per-VUser figures still feed Stopped early,
  the iterations and the Overview; the JSON result data keeps them.
- Clicking a load generator (or its "n scripts") opens a side panel like a transaction's: VUsers, scripts, CPU and
  memory peaks, stopped early; its scripts with VUsers, iterations, stopped early and average response time on that
  machine (find box); the VUsers that stopped early on it, with the time; its CPU and memory over time.
- The Controller (and a machine that was only monitored) shows N/A for VUsers and Scripts instead of 0 — on the page
  (Workload and Overview) and in Excel, Word and HTML / PDF.
- "How to read it" and hover hints explain how Iterations planned is worked out (from the pacing only — random
  pacing uses its average — and why think time is not in it), when it shows "-", what Achieved % means, and what
  Stopped early counts. Light theme: the green pills are a deeper green (contrast 4.3 → above 4.5:1).

##### Changed — Reports: no insights and no "About this report"

- Every report drops the insights and "About this report", which users found confusing: the Word and HTML / PDF
  reports lose the verdict on the cover, "Key findings" and "Checked and fine" in the executive summary, section
  "8. All findings" and "About this report"; the Excel's Test Overview no longer adds "Result: <verdict>" to Run
  Status; the JSON result data (page, redacted, and the CLI's `--out`) leaves out `insights` and `method` and keeps
  the self-checks (`selfCheck`); the CLI's console summary has no Insights block. The page keeps its Overview
  verdict and Insights tab.

##### Changed — Excel report: no Time Series, Insights or About this report sheet

- The Excel workbook drops three sheets users found confusing: **Time Series**, **Insights** and **About this report**.
  It now has Test Overview, Charts (from the page — all 12 charts), Transactions – Full Run, Transactions – Steady
  State, Workload Model, Errors and LG Health. The charts are pictures and never depended on the Time Series sheet.
  The page still shows the insights, and the Word / HTML / PDF reports keep "About this report". Help says "7 sheets".

##### Fixed — progress bar no longer flashes near the end (BUG-085)

- One progress bar for the whole analysis: each stage has its share, so the bar only moves forward; stages
  without a known size shimmer instead of switching to the sliding animation at full width.


##### Changed — Results Analyser matches the portal

- System fonts like the rest of the portal (no Google Fonts request — works the same on locked-down networks),
  drawn icons on the start cards instead of emoji, secondary text at ≥ 4.5:1 in both themes. The analysis,
  exports and CLI are unchanged (92 analyser tests pass).

##### Fixed / Changed — Results Analyser reports (BUG-065, BUG-066)

- Excel: new "Charts" sheet (all report charts, two per row); Time Series and LG Health are plain data
  sheets again and scroll normally (only the header row is frozen).
- PDF and Word: landscape A4; Executive summary mirrors the page (eight figures, web traffic, top
  findings, checked-and-fine summary); test facts with Controller host; full workload design; Count,
  Pass, Fail per period; every error group with its real message (script line included); readable
  times; two charts per page; "About this report" replaces the method/self-check appendix (the
  self-checks stay in the JSON export).
- HTML report is now its own button next to PDF (was under More).

##### Changed — Results Analyser: no duplicate figures, consistent periods

- Overview: "Test statistics" became "Web traffic — whole test" (hits, hits/s, throughput, throughput/s
  with peaks); the VUser, transaction and error figures are only in the tiles. Errors tile shows how
  many different errors; long durations are shortened in tiles ("1 d 3 h 37 min", exact on hover).
- Transactions (page, Excel, Word, PDF): Pass, Fail and Fail % follow the chosen view, so in the
  steady-state view every column covers the steady state (was: whole-run pass/fail beside
  steady-state counts). The details drawer says which period its figures cover.
- Insights: banner counts findings by severity; the errors finding quotes a real message; the steady-
  state finding mentions VUsers that stopped early. Clearer column names in Errors and Workload.
- Demo run (tools/make-demo-run.js) now records bytes received and error messages with script lines.

##### Fixed / Changed — Results Analyser: end-user review of every section

- Steady state in long soaks (BUG-061): ends at the start of the final ramp-down, not at the first VUser
  that stopped on error; VUsers that stopped early are counted, shown in the schedule and raise a finding.
- Workload iterations per script (BUG-062), random think time text (BUG-063), error groups keep the
  script line and show a real message (BUG-064).
- Times are human-readable everywhere ("Thu 08 Oct 2026, 07:31:24 → 09:23:33", "1 day 3 h 36 min");
  no more "t+hh:mm:ss". The analysis window is chosen with date/time pickers.
- Overview: eight tiles (Peak VUsers, Test duration, Steady state, Transactions per second, passed,
  failed, errors, slowest/SLA) and a "Test statistics" card with LRE's summary figures (hits, throughput
  in bytes, passed ratio). Test details: script count instead of ~80 names, Controller host, LoadRunner
  version, readable schedule.
- Workload: "Workload design" (totals row, stopped-early column), "Load generators — VUsers and resource
  usage" (script count, expandable list, Controller role), VUsers with local start/stop times.
- Excel: charts on the Time Series and LG Health sheets (page export), real error messages, readable
  times, "About this report" instead of "Method & Validation" (self-checks stay in the JSON export).

##### Fixed — Results Analyser: chart-library console error

- "Cannot read properties of null (reading 0)" in the browser console (inside ECharts) when charts were
  redrawn quickly, for example on a tab switch followed by a theme change. ECharts draws large charts over
  several frames and dispose() did not cancel the frame already queued. All chart disposal now goes through
  `killChart()` in `web/app.js`, which invalidates the queued frame first. No effect on figures or exports.

##### Changed — Results Analyser: granularity matches LRE's "VuserID" setting; modern results page

- Granularity: LoadRunner's "VuserID" tick under "graph properties to aggregate" MERGES the VUsers.
  The averaged view therefore combines all VUsers per time slot by default ("combine VUsers"),
  which reproduces LRE's aggregated Std Dev / Max / percentiles; untick it (CLI `--per-vuser`) to
  average each VUser separately. Saved settings from the previous version are not reused.
- Results page: compact sticky header with a one-line settings summary ("⚙ Change" opens the
  editor); every panel collapsible with "Collapse all / Expand all", remembered between visits;
  transaction details open in a side drawer (Esc to close) instead of below the table.
- New Overview: verdict card with the top issues, six key figures, one load/throughput/errors chart,
  slowest transactions (P90 bars) and compact findings; test details in a collapsed panel.
- Validation tab removed from the page (technical self-checks remain in the Excel "Method &
  Validation" sheet and the JSON export).
- Every panel now explains itself in plain English: a one-line "what this shows" and an expandable
  "How to read it" (text in `web/notes.js`); column titles and overview tiles have hover help;
  "? Hide / Show explanations" turns them off for experienced users (remembered). Icons on panels,
  tabs and tiles; finding evidence moved behind an "Evidence" toggle.
- The Granularity control is hidden for now (`FEATURES.granularity = false` in `web/app.js`): the
  page shows the exact figures only. The engine and the CLI `--granularity` option are unchanged.

##### Added — Results Analyser: Granularity (exact or LoadRunner-style averaged figures)

- New **Granularity** setting (page, Excel/Word/PDF, CLI `--granularity`). Default **Exact**: every
  transaction counted on its own (unchanged). Choosing 5 s … 1 h shows the figures LoadRunner
  Analysis shows with Data Aggregation on: response times are averaged per time slot (per VUser by
  default, as LRE's "VuserID" option), and Min, Max, Std Dev and percentiles are taken over those
  averages, weighted by count. Count, Pass, Fail and Average do not change. Charts use the same slots.
- Plain-English help on the page ("What is this?"), a banner whenever averaged figures are shown,
  and the same explanation in the reports' method sections. The choice is remembered per test.
- Very large runs (over 20 M transactions): 200 s per VUser is prepared while the file is read;
  other sizes via the CLI (`--granularity 300`, `--all-vusers`).
- Replaces the charts-only "Chart granularity" control (CLI: `--chart-granularity`) and the hidden
  load-generator-based `--lre-granularity` diagnostic.

##### Fixed — Results Analyser: shared transactions reported per script (BUG-060)

- A transaction used by several scripts (e.g. Login, Logout) now has one row per script with
  that script's own figures; previously the all-scripts total was repeated under every script
  and inflated each script's subtotal and TPS.
- "Count" is now passed + failed instances (as LRE's Transaction_Count); response-time
  statistics still use passed instances only.
- P98 added to the transaction summary.
- Error summary counts SqliteDb.db rows with Type 2 (errors); other message types are reported
  separately in the self-checks.
- CLI console: the Std Dev column was always "-"; fixed.

##### Fixed — Results Analyser transaction figures (BUG-059)

- RawData.eve transactions are now read from the transaction records (sub-types 12586944,
  12586945, 12619721), not from sub-type 762 (per-request data points). Response time is the
  record's end minus start time, in seconds. Counts, response times, percentiles, TPS, SLA,
  Apdex and insights were all wrong before this fix.
- Transaction names: RawData.eve uses internal ids that differ from RawData.map. Names are now
  matched against LRE's per-transaction response-time graph in sum_data (count, mean, max);
  unmatched ids are reported in the self-checks instead of being guessed.
- Pass / fail come from the transaction records (failed records counted, not timed, as LRE does);
  sum_data pass/fail graphs are used as a cross-check.
- sum_data: the "Name,measurementId" measurement format is now read.
- Validation tab: transaction-name matching table and data-point (HTTP code) counts.

##### Added — Results Analyser (LRE raw results), new portal menu "Results"

- New separate module `lre-results-analyser/`: analyses a LoadRunner Enterprise run from its raw
  results folder or ZIP, independently of LRE Analysis. Runs in the browser — results are never
  uploaded or stored on the server; any size is streamed (ZIP64 read in place).
- Transaction summary for the full run and the steady state (exact nearest-rank percentiles,
  TPS, pass/fail, SLA, Apdex), adjustable analysis window, workload model (pacing, think time,
  iterations planned vs achieved), errors from `SqliteDb.db`, load-generator health from sum_data.
- Dashboard with 12 charts (load, response time, TPS, latency and VUser heatmaps, TPS vs RT,
  errors, HTTP codes, throughput, LG CPU, RT per LG, distribution).
- Insights: pacing / Little's Law, degradation trend, level changes, spikes, LG bias, LG CPU,
  errors, SLA/Apdex; overall verdict.
- Exports: Excel (9 sheets), Word, PDF/HTML report, JSON (optionally redacted).
- Command line for very large runs: `node lre-results-analyser/cli/analyse.js`.
- Server: serves the module's static files at `/ra` and the page at `/results-analyser`
  (both also under `/converter`). Help: new "Results Analyser" section.

#### CDP Recorder and the retired browser extension

##### Fixed — Start recording when the CDP Recorder was started by hand (version 0.2.1, BUG-119, BUG-120)

- Where the browser may not start programs, the `perfx-recorder:` link could not hand the page to a recorder started
  by hand, and Start recording ended with "The CDP Recorder did not start" although it was running. Now the page asks
  the running recorder, its toolbar shows **Allow this page to start recordings?** with the page's address, and after
  **Allow** the recording starts by itself. Allowed addresses are remembered for the Windows user
  (`%LOCALAPPDATA%\PerfX\cdp-recorder\allowed-pages.json`); the toolbar opens by itself if it is not open. The page's
  messages now tell "not running" from "running but not allowed yet"; Help, the user guide and the ZIP's read-me say
  what to do. A recorder older than 0.2.1 still gets the link (the page asks for the newer download).
- Quit / Ctrl+C sent before the toolbar had opened is no longer ignored (BUG-120).
- Wording: **Open a private window** is described as optional (untick it when an application does not work in a private
  window — every recording starts signed out in a fresh browser profile either way); the set-up steps suggest a folder
  where the computer lets you run programs, such as `C:PerfXcdp-recorder`, not Downloads or a temporary folder (was a
  folder in the user profile) — on the page, in Help, the user guide and the ZIP's read-me.

##### Added — recordings started from the Recorder page (step 1 of 4: the CDP Recorder, version 0.2.0)

- Every start of `cdp-recorder.exe` registers a `perfx-recorder:` link for the current Windows user (no administrator
  rights): the user extracts the ZIP to a folder that stays and double-clicks the .exe once. The Recorder page's
  coming "Start recording" button opens that link; the recorder waits in the background for the page.
- The page asks for a recording (address, Edge or Chrome, private window, name, first transaction): the recorder opens
  the recording window and the floating toolbar, records, opens the address as soon as capture is confirmed (its first
  request is recorded), shows the requests as they happen, and on Stop saves `<name>_<date>_<time>.har` to the user's
  Downloads folder (a redirected one too) and closes its windows. Pop-ups and new tabs are recorded in private windows
  too (checked in Edge and Chrome). It closes itself after an hour without use.
- Double-clicking the .exe works exactly as before; a second double-click now says the recorder is already running
  instead of failing on the busy port.
- Security: the recorder's local control service answers only this computer, and only its toolbar and the PerfX
  Studio page that started it through the link — any other web site gets the running / recording counts only (BUG-114).
- Both start-up files share one module (`src/app.ts`) instead of two near-copies.
- Fixed BUG-115: **Quit** on the toolbar (and Ctrl+C, closing the console window, closing after an hour) saves a recording
  that is still running before closing — it used to be thrown away.
- Fixed BUG-118: after Stop, a recording started from PerfX Studio closed the recorder's windows after 1.5 seconds while
  the toolbar showed "Download HAR". The toolbar now says "Saved to your Downloads folder — it is open in PerfX Studio
  now" and counts down 10 seconds before closing the windows, with Keep open and Close windows.
- Fixed BUG-117: Stop Recording and Quit on the floating toolbar asked with the browser's own box, wider than the toolbar
  window — its OK / Cancel buttons could not be seen. They now ask inside the toolbar (Save / Cancel, Quit / Cancel).
  A recording started from PerfX Studio is saved without asking for a name.
- Fixed BUG-116: closing the recording browser took about 10 seconds and left its temporary profile on disk (the
  browser's crash reporter kept files locked); it now takes about 4 seconds and the profile is deleted. Only processes
  using that temporary profile are ended — never the user's own browser windows.

##### Fixed — CDP Recorder no longer gives up on a registry value alone (BUG-111)

- The recorder always tries the browser, even when the registry has `RemoteDebuggingAllowed = 0`; the value only
  shortens the wait (12 s) and explains a real failure. Before, it stopped at once with "does not allow remote
  debugging on this machine" without trying.

##### Fixed — CDP Recorder would not start on some machines (BUG-086)

- The recording browser picks a free debug port itself (it was always 9333, which fails silently where that port is
  taken or reserved by Windows); the recorder connects over 127.0.0.1.
- A browser policy that blocks remote debugging is found in the registry before launch and named in the message;
  when Edge is blocked the recorder uses Chrome by itself, and the floating toolbar opens in the same browser.
- `--browser=chrome` (and every other `--option=value`) now works; before, the value was ignored.
- Clearer messages (port, connection error, browser exit); 30 s start-up wait; no Node deprecation warning.
- Rebuilt `dist/cdp-recorder.exe` / `.zip` — copy the new zip to the server's dist folder.

##### Removed — PerfX Recorder browser extension; Docs/ made local-only

- `perfx-recorder-extension/` deleted (replaced by the CDP Recorder) and purged from the GitHub history of
  every branch. Home page: hidden extension banner, install modal and its CSS/JS removed; tool card,
  decision guide and Recorder help now list two recording options (CDP Recorder, Classic bookmarklet).
  Server: `GET /downloads/recorder-extension` removed (`archiver` stays — the CDP Recorder download uses it).
- `tests/unit/harBuilder.test.js` now tests `cdp-recorder/recorder/src/har-builder.js` (the same code).
- `Docs/` is local-only: added to `.gitignore` and purged from the GitHub history of every branch.
  The bug tracker moved to `BUGS.md` at the repo root.
- `devweb-prompts/` is local-only: added to `.gitignore` and purged from the GitHub history of every branch.

##### Changed — Recorder page: CDP Recorder replaces the address-bar and net-export methods

- Removed the "Alternative: Address Bar Method" and "Multi-tab / Popup recording
  (chrome://net-export/)" panels from the Recorder tool. In their place, a CDP Recorder
  section: download the ZIP, extract, run `cdp-recorder.exe`, record in the recording
  window, and drop the HAR in. The download link works at `/recorder` and under `/converter`.

##### Changed — CDP Recorder is downloaded as a ZIP

- "Get CDP Recorder" now downloads `cdp-recorder.zip` (the `.exe` plus a README.txt)
  instead of a bare `.exe`, which some corporate proxies block. The ZIP is also smaller
  (about 35 MB against 90 MB).
- `npm run build:exe` now writes `dist/cdp-recorder.zip` as well; `npm run build:zip`
  re-zips an existing `.exe`. Deploy only the ZIP to the server's `dist` folder.
- Servers that still have only `dist/cdp-recorder.exe` keep working: the download falls
  back to it when no ZIP is present.
- Home page, help text, CDP Recorder user guide and IIS deployment guide updated
  ("extract the ZIP first, then run cdp-recorder.exe").

##### Fixed — CDP Recorder / extension downloads 404 on IIS (BUG-EXT-017)

- Download links (and the analytics script) on the home page now include the `/converter`
  prefix when the app runs under the IIS virtual directory; download routes answer at both
  `/downloads/...` and `/converter/downloads/...`.
- Clearer message when `cdp-recorder.exe` hasn't been copied to the server.
- IIS deployment guide: corrected the download test URL and split the 404 troubleshooting row.

##### Added — CDP Recorder user guide (HTML, with screenshots)

- `Docs/user/CDP-RECORDER-USER-GUIDE.html`: a single self-contained page for end users —
  download, launch, recording transactions, the "no requests" warning, saving, loading into
  Script Studio, using Chrome, data handling, troubleshooting and command-line options.
  All screenshots are captured from the real tool by
  `cdp-recorder/recorder/tests-manual/capture-guide-screenshots.mjs`; rebuild the page with
  `cdp-recorder/recorder/scripts/build-user-guide.mjs`.

##### Fixed — CDP Recorder toolbar layout (BUG-EXT-016)

- Completed-transaction chips no longer render oversized or spill out of their card; the
  toolbar scrolls instead of clipping when it's full.

##### Fixed — CDP Recorder: empty transactions, unclear recording window, Quit cleanup (BUG-EXT-014, BUG-EXT-015)

- The recording browser now opens on a "This is the RECORDING window" page instead of a blank
  `about:blank`, and the toolbar's notice points users to it — previously nothing identified
  which window was being recorded, and browsing in a normal browser silently captured nothing.
- The toolbar warns immediately when a transaction ends with zero captured requests.
- Script Studio no longer shows an empty transaction whose only traffic was filtered noise
  (`pruneEmptyPagerefTransactions()`), and no longer generates an empty transaction for it.
- Quit now actually runs cleanup on Windows (was leaking two temp Edge profiles per session).
- New Playwright end-to-end test: `cd cdp-recorder/recorder && npm run test:e2e`.

##### Added — CDP Recorder: standalone HAR recording with no browser extension

The existing `perfx-recorder-extension` requires installing a Chrome/Edge extension, which
corporate Group Policy blocks on several client machines (the original reason this track
started). CDP Recorder solves the same problem — recording a browsing session, including new
tabs and popups, into a HAR for Script Studio — using Chrome DevTools Protocol directly
instead, with no extension install at all.

Built in `cdp-recorder/` as a fully isolated, deletable folder (per the project's own "safe
to remove if it doesn't work" convention). Key pieces:

- `cdp-recorder/probe/` — Phase 0 feasibility probe, confirmed raw CDP access, custom launch
  flags, and `Target.setAutoAttach`'s popup-race fix all work on the actual corporate-managed
  machine, not just a dev box.
- `cdp-recorder/recorder/` — the real capture engine. `bg-detector.js`, `har-builder.js`,
  `url-normalizer.js` ported byte-identical from the extension (zero `chrome.*` dependency).
  `cdp-capture.ts` is the actual fix for the extension's reactive-attach popup race:
  `Target.setAutoAttach({waitForDebuggerOnStart: true})` pauses every new target, including
  the very first tab, before anything on it can run, and turns Network capture on before ever
  resuming it — architecturally closes the race instead of trying to win it.
- A local web UI (not a CLI) — a floating, chrome-less toolbar window (Edge/Chrome `--app=`
  mode), deliberately a separate browser process from the one being recorded, so its own
  traffic never pollutes the HAR. Start/Stop/Transaction buttons, live active/background
  counts, a completed-transactions trail.
- Transaction boundaries now embed a screenshot of every open page (main tab + any popup) in
  the HAR (`_perfx_screenshots_start`/`_perfx_screenshots_end`), extractable via
  `inspect-har.mjs` into real `.png` files.
- Packaged as a single self-contained `.exe` (Node's built-in Single Executable Applications
  feature + esbuild bundling) — no Node.js or npm install needed on the machine that runs it.
  Confirmed running clean on the real corporate-managed machine, no AV/EDR or SmartScreen
  block.
- Integrated into the Converter portal: a new banner on `/converter` (same visual slot as the
  currently-disabled extension banner) offers a download, or detects an already-running
  recorder via a local `fetch()` from the visitor's own browser and offers to open its toolbar
  directly instead.

Two real bugs found via actual corporate-machine testing, not assumed away: a `Network.enable`
timeout on a slow renderer start (corporate AV/EDR overhead, not reproducible on a dev
machine) that originally meant a target's first request was silently never captured — fixed
with a background retry instead of giving up after one timeout; and a stale deployment of
`src/web/public/VuGen-Script-Studio-correlation.js` on the corporate machine (no `git pull`
access there, prior updates had been ad-hoc copy-paste) that made transactions appear to not
work in Script Studio at all, traced down to the actual missing code via direct inspection of
the user's real `parseHar`/`detectMarkers` functions rather than guessed at.

Full history: `CDP-RECORDER-IMPLEMENTATION-PLAN.md`.

Files changed: `cdp-recorder/` (new), `src/web/server.js` (new `/downloads/cdp-recorder`
route), `src/web/views/index.ejs` (new banner + updated Help/decision-card copy),
`Docs/deployment/DEPLOYMENT-IIS.md`, `Docs/deployment/DEPLOYMENT-IIS-visual.html` (new Step 5c)

##### Changed — PerfX Recorder Extension home page banner temporarily hidden

The "New / PerfX Recorder Extension" promo banner on the home page is now hidden by default.
Several corporate environments block `chrome://extensions` → Load unpacked via Group Policy,
so promoting an install path some users can't complete was creating confusion.

Nothing was removed — the banner markup, CSS, download route, and install modal are all
still in place and functional. The extension is still reachable via the **Help → Recorder**
in-app doc link ("Get the extension →") and via `GET /downloads/recorder-extension` directly.

To re-enable: flip `SHOW_EXT_BANNER` from `false` to `true` in `src/web/views/index.ejs`
(just above the `<!-- PerfX Extension banner -->` block). See
`Docs/EXTENSION-RECORDER-PLAN.md` → "Distribution status" for full detail.

Files changed: `src/web/views/index.ejs`

##### Added — PerfX Recorder Extension download (home page)

Users can now download the PerfX Chrome extension directly from the home page without any new
user-facing URL. A banner card between the tool grid and "Which tool?" section shows the
extension, a comparison table (Bookmarklet vs Extension), and a 5-step install guide modal.

Implementation:
- `src/web/views/index.ejs`: extension banner HTML, modal HTML (comparison table + install steps),
  CSS for banner + modal components, `openExtModal()` / `closeExtModal()` JS
- `src/web/server.js`: `GET /downloads/recorder-extension` route — ZIPs
  `perfx-recorder-extension/` on demand via `archiver` and streams to browser
- Recorder card description updated to mention both recording methods
- Help section updated with "Two ways to record" callout + link to modal

#### Script generation — JWT, DPoP and VuGen runtime

##### Fixed — VuGen: values read from a response header (BUG-126, BUG-127)

- Script Studio and the HAR Explorer now stop at the right boundary, so a value inside a header no longer comes with the text after it. A value in the query of a redirect is read with a regular expression.
- A header name now matches in any letter case (`LB/IC=`), in Script Studio, the HAR Explorer and the converters.
- JMX regular expressions with a scope now run: `SEARCH_FILTERS` is written before `Scope=`.

##### Fixed — DevWeb: values read from a response header (BUG-125)

- Converters, Script Studio and the HAR Explorer wrote a right boundary of `\r\n`, which the DevWeb engine never finds, so the value was empty. A header is now read to its end.
- Values in the query of a redirect are read with a regular expression, because DevWeb sorts that query. A relative `Location` is matched by its path. VuGen scripts are unchanged.

##### Fixed — Converters: values read inline from the response (BUG-122)

- `pm.response.json().token`, `res.getBody().token`, `JSON.parse(responseBody).token`, `pm.response.headers.get("X")`, `res.getHeader("x")`, `pm.cookies.get("x")` and `text.match(/…/)[1]` written directly inside a setter now get the right extractor. Before, the value was cut at its first `)`: broken paths such as `$.json(`, and empty values in the next requests.
- `list[list.length-1].field` now extracts the last item (`$[-1:].field`).

##### Fixed — Converter DevWeb: DPoP header no longer in the shared defaults (BUG-123)

- A `DPoP` or `DPoP-PF` header on every request stays per request, as in VuGen. Requests on the wire are unchanged.

##### Fixed — Postman / Bruno / JMeter converter: scripts that did not run (BUG-097 … BUG-104, BUG-108)

Found by running the converter's outputs with the real VuGen and DevWeb engines through a test proxy, old and new
side by side.

- **VuGen sent `Bearer {access_token}` literally in the first iteration** (BUG-098): `Authorization` was an auto
  header set before the token existed. It is now added to each request that sends it; the token request sends none,
  as in Postman. DevWeb no longer sends an empty `Authorization` on the token request.
- **DPoP proofs are accepted** (BUG-097): one proof right before each request, for the URL actually sent (VuGen used
  to sign the literal `{base_url}/…`), with `ath` for the token the request presents; works from the second
  iteration on (BUG-092).
- **A URL ending in a line break** no longer breaks VuGen compilation (BUG-099).
- **DevWeb**: form-data bodies are real `load.MultipartBody` entries instead of a syntax error (BUG-101); rts.yml
  values such as `{{vault:key}}` are quoted so DevWeb loads them (BUG-100); a variable declared with an empty value
  sends nothing instead of a literal `{{site}}` that stopped the Vuser (BUG-102).
- Result on the sample collections: every DevWeb `main.js` parses (6 of 69 did not); the Salesforce and Bruno YAML
  scripts now compile in VuGen and run in DevWeb (74 requests, before 0).
- **XML responses**: a value a script reads with Postman's `xml2Json(...)` is an XPath extractor in both formats
  (was a broken JSON path); namespaced XML (Salesforce Bulk API) works in both engines (BUG-103, BUG-104).
- **Windows sign-in set on the collection** is used (it was ignored, BUG-108); VuGen `web_set_user` is in Action.

##### Fixed — VuGen: JavaScript helpers lost from the second iteration; DPoP in the Recorder and Script Studio (BUG-091 … BUG-096)

- With **Simulate a new user on each iteration**, VuGen empties its JavaScript engine, so DPoP / PKCE / JWT
  functions were "not defined" from iteration 2. Action now loads `lre-utils.js` again at its top (all tools)
  (BUG-092).
- **DPoP** (Script Studio, Recorder DevWeb): one proof per request for the URL as sent, with the right `ath`;
  the Recorder's DevWeb header was the literal text `load.global.dpop_proof` (BUG-093, BUG-094).
- **Script Studio DevWeb**: Basic-auth scripts no longer stop at once (BUG-095); recorded Negotiate / NTLM tickets
  are no longer replayed (BUG-096).
- Long VuGen bodies are split only between whole escape sequences — a recording of a large public site compiles (BUG-091).

##### Fixed — JWT stored under the signing library's name (BUG-081)

- A pre-request script that first keeps the downloaded signing library (`pm.globals.set('jsrsasign', …)`) and
  then stores the token now gets the token's real name (`jwt_token`): library-loading variables are skipped when
  the JWT output is chosen. Fixes the bundled `jwt_ps256_20api_collection.json` example in DevWeb and VuGen.

##### Fixed — VuGen JWT: "RSA parse: expected outer SEQUENCE" and "// line comment" warning (BUG-054)

- `lre-utils.js`/`.dat` now accept a private key whose newlines are written as `\n`, which
  is how `default.cfg` stores it — previously every VuGen JWT using a multi-line PEM from
  `[CommandArguments]` failed in vuser_init. DevWeb was unaffected.
- Generated VuGen JWT code no longer contains a literal `//` inside `web_js_run` (VuGen
  warning MWAR-26311).

##### Fixed (BUG-051) — Same VuGen "invalid label" typo in two more, separate generators

The user reported still hitting the "SyntaxError: invalid label" error after BUG-046, found
a colon-instead-of-semicolon typo in their own generated `vuser_init.c`, fixed it locally,
and asked for a cross-check. Confirmed via full git history that the server-side converter
(`src/generators/vugen/scriptGenerator.js`) has never had this typo — it lives in two other,
entirely separate VuGen generators that a prior fix never touched: `src/web/public/
studio-codegen.js` (Script Studio) and `src/web/public/VuGen-Recorder-generators.js`
(Recorder tool). Both render `'DPoP engine initialized successfully':` (colon) instead of
`;` in the DPoP init `Code=` string. Fixed both (one character each).

Self-correction during this fix: initially also suspected both files shared BUG-050's
DPoP-header-classification bug and added a matching fix to each, but direct end-to-end
testing (loading each file and calling its real code-generating function with fabricated
HAR data) showed both already correctly exclude DPoP headers from global classification via
their own pre-existing `SKIP_HDR_AC` set — that bug never existed there. Reverted those
unnecessary additions rather than leave dead code implying a fix that wasn't needed.

New regression test: `tests/unit/vugenClientCodegenDpopInit.test.js` (3 tests) — extracts
the real `Code=` string from each generator's live output and parses it with `new
Function()`; verified against the original typo. All 206 unit tests pass (was 203).

Files changed: `src/web/public/studio-codegen.js`, `src/web/public/VuGen-Recorder-generators.js`,
`tests/unit/vugenClientCodegenDpopInit.test.js` (new)

##### Fixed (BUG-050) — VuGen DPoP header sent unresolved/empty on every request

Found by cross-checking JWT+DPoP together after the user asked to verify DPoP worked
following an unrelated fix. `analyzeCommonHeaders()` in
`src/generators/vugen/scriptGenerator.js` classified a "DPoP" header as GLOBAL whenever it
appeared in >=70% of requests with the same value template — always true for DPoP, since
every request uses the literal same `{{dpop_proof}}` placeholder even though each one needs
a genuinely different, per-request-bound signed value.

That misclassification broke DPoP two ways at once: `generateAddHeaders()` skips any header
already in `globalHeaders`, so the already-correct per-request wiring
(`request._dpopParamMap`, sequence-numbered params like `_dpop_proof_1`/`_dpop_proof_2`)
never ran; the only thing emitted was `web_add_auto_header("DPoP", "{_dpop_proof}")`, a
parameter that is never populated anywhere. Every VuGen script with a DPoP header has
always sent an unresolved/empty value — in every DPoP script this tool has ever generated.

Fix: DPoP/DPoP-PF headers are now always forced into `perRequestKeys`, mirroring the
existing Content-Type special-case, so the already-correct per-request logic actually runs.

New regression test: `tests/unit/vugenDpopHeaderClassification.test.js` (4 tests) — verified
by reverting the fix and confirming all 4 correctly failed. DevWeb was unaffected (calls
`getDpopProof()` inline per-request already, never goes through this code path).

Files changed: `src/generators/vugen/scriptGenerator.js`,
`tests/unit/vugenDpopHeaderClassification.test.js` (new)

##### Fixed (BUG-049) — Shared JWT output-variable detection picked the wrong variable

The real root cause behind a user report that a combined JWT+DPoP script still failed
after BUG-048 was fixed. `CustomScriptParser.extractJwtClaimMap()`
(`src/analyzers/customScriptParser.js`, shared by both DevWeb and VuGen generators) scanned
every `.set()` call in a pre-request script and kept overwriting `map.output` on each
match, so the LAST `.set()` call won — regardless of whether it had anything to do with the
JWT. A script that signs a JWT and stores it first (`pm.environment.set('client_assertion',
sJWT)`), then does something unrelated afterward (e.g. a DPoP proof placeholder), ended up
with the JWT's output variable wrongly named after the LATER, unrelated `.set()` call.

BUG-048's fix (use `cm.output` as the storage variable) faithfully propagated this wrong
name — the JWT got stored under the wrong variable in both DevWeb and VuGen output, while
the real `{{client_assertion}}` reference in the request body was never assigned.

Fix: `extractJwtClaimMap()` now takes the FIRST `.set()` match, not the last — consistent
with `detectJwtUsage()`'s outputVars, which the generators' `_primaryOut` already treats as
"first non-library match wins" elsewhere in the same pipeline. Fixes both protocols at once
since the analyzer is shared.

New regression test: `tests/unit/extractJwtClaimMap.test.js` (4 tests) — verified by
reverting the fix and confirming 2 of 4 correctly failed. All 203 unit tests pass (was 195).

Files changed: `src/analyzers/customScriptParser.js`,
`tests/unit/extractJwtClaimMap.test.js` (new)

##### Fixed (BUG-048) — DevWeb primary JWT stored under the wrong variable, sent as undefined

Found while proactively reviewing the JWT path before the user had tested it (not a user
report). `generateInitialize()` and the refresh block in `generateAction()`
(`src/generators/devweb/scriptGenerator.js`) hardcoded `load.global.jwt_token` as the
storage variable for the primary JWT. But `replaceParameters()` substitutes the original
script's real output variable (e.g. `{{client_assertion}}` -> `load.global.client_assertion`,
extracted from `pm.environment.set('client_assertion', ...)` into
`jwtClaimMap.output`) — a different variable that was never assigned. The JWT was correctly
generated but stored somewhere nothing ever read; any request body/header referencing it sent
`undefined`. Invisible to `node --check` and to every existing test, since nothing previously
verified the variable a generated script *writes* matches the one it *reads*. Confirmed by
generating a realistic JWT-only script end-to-end and inspecting the actual output.

VuGen's generator was checked and already did this correctly
(`src/generators/vugen/scriptGenerator.js:1228`); DevWeb's per-request/secondary-JWT path
(BUG-036) was also already correct — only the primary JWT path in `generateInitialize()`/
`generateAction()` had the hardcoded literal.

Fix: both locations now derive the target variable from `cm.output` (sanitized), falling
back to `"jwt_token"` only when no output variable was ever detected.

New regression test: `tests/unit/devwebJwtOutputVar.test.js` (5 tests) — verified as a real
guard by reverting the fix and confirming it fails before restoring. All 195 unit tests pass
(was 190).

Files changed: `src/generators/devweb/scriptGenerator.js`,
`tests/unit/devwebJwtOutputVar.test.js` (new)

##### Fixed (BUG-047) — Hardened generated package.json against ESM/CJS ancestor conflicts

User reported `require is not defined in ES module scope, you can use import instead`
running a generated DevWeb script. Root cause is environmental: Node.js resolves module
type by walking UP the directory tree for the nearest `package.json`; if a DIFFERENT
`package.json` above the script's actual folder has `"type": "module"` (a stray file, or
an IDE-scaffolded DevWeb project template) and our own shipped `package.json` isn't present
in that exact folder, `require()` disappears entirely. Confirmed via direct reproduction
that our generated `package.json` never had `"type": "module"`.

Fix: `generatePackageJson()` in `src/tools/collection-converter/index.js` now explicitly
sets `"type": "commonjs"` (previously relied on the implicit default), and the generated
`README.md` now has a Troubleshooting entry explaining the directory-walk mechanism.

Files changed: `src/tools/collection-converter/index.js`

##### Fixed (BUG-046) — VuGen "invalid label" SyntaxError running DPoP or JWT scripts

User reported `Error from JS Engine: SyntaxError: invalid label` executing a generated
VuGen script with DPoP in real LoadRunner, right after generating it successfully.

Root cause: 3 ES3-illegal trailing commas in object literals in `lre-utils.js`/`.dat` —
in `_generateDpopKeyPair()`, `generateDpopProof()` (every per-request DPoP proof, not just
init), and `createJWT()` (every plain VuGen JWT, unrelated to DPoP). `git blame` traced them
to a commit that landed hours BEFORE BUG-040's cleanup the same day — that cleanup covered
function-call and array-literal trailing commas but never checked object literals, so these
3 survived. `node --check` cannot catch this class of bug: Node's parser has accepted
trailing commas in object/array literals since ES5/ES2015 and silently allows them, but
VuGen's real JS engine (ES3-level) rejects them.

Fix: removed all 3 trailing commas (semantically a no-op — all existing tests pass
unchanged) in both `lre-utils.js` and `lre-utils.dat` (kept byte-identical).

**New regression test**: `tests/unit/lreUtilsEs3Compat.test.js` parses both files under
`ecmaVersion: 3` via `acorn` (added as an explicit devDependency), plus an independent regex
cross-check and a byte-identical check — closing the gap that let this bug class through
twice. Verified as a real guard (not a false pass) by reintroducing one trailing comma and
confirming the test correctly fails. New CLAUDE.md rule (`CRITICAL Architecture Rules` #8)
documents that `node --check` is not a valid compatibility gate for this file.

Files changed: `lre-utils.js`, `lre-utils.dat`, `package.json`, `package-lock.json`,
`tests/unit/lreUtilsEs3Compat.test.js` (new), `CLAUDE.md`

##### Fixed (BUG-045) — Syntax error in every DevWeb script using DPoP

`generateInitialize()` in `src/generators/devweb/scriptGenerator.js` emitted a stray `"` in
the DPoP key-init line: `` load.global.${this.dpopKeyVar || "dpop_jwk"}" = load.global... ``.
This rendered as `load.global.dpop_jwk" = load.global.dpop_jwk || null;` in every generated
DevWeb script that uses DPoP signing — a JavaScript syntax error that broke the whole
`initialize()` block. Found while re-checking JWT/DPoP code for other issues (not previously
reported by a user).

Fix: removed the stray `"`, matching the dot-notation `load.global.<var>` pattern already used
everywhere else DPoP touches `load.global` in this file. Verified by calling the real
`generateInitialize()` (default and custom key-variable name) and parsing the actual returned
string with `new Function()`; confirmed the new regression test fails against the original
buggy code before confirming it passes against the fix.

Files changed: `src/generators/devweb/scriptGenerator.js`,
`tests/unit/devwebDpopInit.test.js` (new)

#### Recorder and Script Studio — generated scripts

##### Changed — Servers: named by role, DevWeb override, only the servers used, renamable in Script Studio; prefetches and ad pixels left out (BUG-105 … BUG-107, BUG-109)

- **Default server names say what the server does** (all four tools, both formats): the recorded application is
  `App_Server`; `api.` / `login.` (`auth.`, `sso.` …) / `cdn.` (`static.` …) servers are `Api_Server`, `Auth_Server`,
  `Static_Server`; well-known services by purpose — `Recaptcha_Server`, `Google_Fonts`, `Okta_Server`,
  `Microsoft_Login`, `Cloudfront_Cdn` …; another server of the application `<Subdomain>_Server`, any other
  `<Organisation>_Server`; the application on another port `App_Server_8443`. Was `Host_<domain>`. Same requests on
  the wire in VuGen and DevWeb (only the names changed).
- **Script Studio Domains list**: analytics / ads servers are folded under "Analytics / ads — always left out"
  instead of looking ticked (BUG-109).

- **DevWeb runs against another environment without editing**, like VuGen's Runtime Settings attribute:
  `const App_Server = load.config.user.args["App_Server"] || 'shop.example.com';` — a user argument with the
  parameter's name (rts.yml `userArguments`, or `-userArgs`) wins. Recorder, Script Studio and the converters.
  Checked with DevWeb: without the argument the recorded server, with it the new one.
- **Only the servers the script uses are declared** (VuGen `set_server`, DevWeb `const`) — a server seen only in a
  header of a page resource no longer gets a parameter (BUG-105).
- **Script Studio: rename a server** — "Parameterization details" lists the servers with their parameters; Rename
  checks the name (letters, numbers, underscores; not already used), updates vuser_init, every step and main.js,
  and offers Undo. Names chosen in the Recorder still carry over when a recording is opened in Script Studio.
- **Browser prefetches** of a page that is then opened are left out ("browser prefetch") — the page was loaded twice
  (BUG-107). **Google ad pixels** (`www.google.com/ads/…`, `/pagead/…`) are analytics / ads; Script Studio
  uses the same analytics / ads list as the Recorder (BUG-106).
- DevWeb header names are written in lower case everywhere (recordings mixed `Referer` and `referer`).

##### Changed — Generated VuGen scripts laid out the way a performance engineer would (Recorder, Script Studio, converters)

The same rules in all four tools; checked by running old and new scripts with VuGen and DevWeb through a test proxy
(the requests on the wire are the same apart from the fixes listed above).

- **vuser_init** sets, once per Vuser: the servers (`set_server`), the SSL setting (`web_set_sockets_option`) and
  the headers **every** request sends with one value (`web_add_auto_header`). Action starts with one comment saying so.
- **Servers**: `set_server("App_Server", "shop.example.com")` — an attribute with the same name in **Runtime
  Settings › Additional attributes** wins, so one script runs against each environment without editing it. Script
  Studio and the converters now name servers like the Recorder (by role, see above; was `SERVER_HOST` / `ServerHost1`),
  replace the longest name first, and declare only the servers the script calls (the converters used to declare an
  unused `ServerHost`).
- **Headers**: a header is global only when every request sends it with one value (was: 70 % of requests, so the
  others got it too), and never `Authorization`, cookies, DPoP, `Origin` or CSRF headers. In a script made from a
  recording the browser's User-Agent goes to the run-time settings (Browser emulation). `web_set_user` stays in Action.
- **Think time** between steps, none after the last one (the converters added it twice between folders); DevWeb
  uses `load.thinkTime`, which follows the run-time settings, instead of `load.sleep`. Recorder / Studio: 3 s,
  in one `think_time` variable.
- **Mode=HTML** only on page loads; API calls use `Mode=HTTP` (all converter requests).
- Converter VuGen scripts use one indentation (4 spaces) and no runs of blank lines.
- Help: "Server names" updated, new "How the generated VuGen script is laid out".

##### Changed — Recorder: server names in vuser_init, renamable, used everywhere; one row of type buttons; left-out requests hidden (BUG-087 … BUG-090)

- **Server names.** Every server the script calls gets one parameter, named after its domain
  (first `Host_<domain>`; now by role — `App_Server`, `Api_Server` …, see the entry above), the
  same name in VuGen and DevWeb. VuGen sets them once per Vuser in `vuser_init.c` (`set_server`, see the entry above), DevWeb as
  a `const` at the top of `main.js`; Action.c says where they are. They are used in every URL, `Referer` /
  `Origin` / other header, `EXTRARES` / `resources[]` line, form value and body — also `https:\/\/host`
  (JSON) and `https%3A%2F%2Fhost` (`redirect_uri`), the DPoP proof URL, `web_set_user` and
  `setUserCredentials`. Before, only the busiest server and servers named in a header were parameters
  (`ServerHost`, `ServerHost1` …), set at the start of Action.
- The **main application** is the server of the first page of the journey (BUG-087).
- **Rename**: the Domains list shows each server's parameter with a Rename link; the new name is used
  everywhere, in both formats, also after a format change; names the script already uses are refused; Undo.
  The value stays the server name only (no `https://`), so encoded and scheme-less uses are covered too.
- **One row of type buttons** — Doc, Fetch/XHR, JS, CSS, Img, Font, Media, Other, each with its count —
  replaces the "Static assets" tick box plus the "Types in the script" chips, which could show CSS as on while
  "Static assets" still left it out. JS, CSS, Img and Font start off: by default exactly the same requests as
  before are in the script. JSONP or a pixel answering HTML count as Fetch/XHR / Other, so they stay in.
- **Left-out requests are hidden**: each transaction ends with one line — "+ 56 requests left out — 31 analytics
  / ads, 9 CSS …" — with Show; **Show left-out** draws them all, faded, as before (remembered).
  **Collapse all**, **Select mode** and **Show left-out** sit together in the Requests header (they act on the
  list), so the filter row stays one line; the request list hides with an icon, like the other panes.
- **Domains**: the ones in the script first, each with its parameter; the others folded under "Not in the
  script". Leaving out a domain the script seems to need (a page of the journey, a redirect to it, sign-in,
  cookies) asks first.
- **Analytics / ads** also leaves out Google's ad-consent, ad-quality and ad-tag servers and common ad exchanges
  and verification servers (fundingchoicesmessages, adtrafficquality, googleadservices, googletagservices,
  2mdn, casalemedia, criteo, …) — on a recording of a site with ads, 15 requests are now in the script instead of 65.
- Script generation is about 15 % faster on a 20,000-request recording (compiled server patterns are reused).
- A transaction whose START is missing from the recording (END only) now starts where the previous one ended,
  instead of an unmatched `lr_end_transaction` (VuGen) or a lost transaction (DevWeb) (BUG-090).
- Script Studio and the converters name servers the same way (see the entry above).

##### Fixed — Resources missing from every page after the first (BUG-058)

- Files the browser reused from its cache on later pages are listed on those pages again
  (VuGen `EXTRARES`, DevWeb `resources: [...]`), as VuGen records them; VuGen's "Simulate
  browser cache" decides on replay whether to download them. This reverses the "browser-cache
  hits are no longer scripted" rule from the entry below, which left page 2 onwards empty.
  Failed/cancelled loads and repeats on the same page are still skipped.
- Single-page apps: in a transaction with no page load, resources are now listed on the API
  request in progress instead of becoming separate requests; resources that load before a
  transaction's first request attach to it.

##### Fixed — Page resources now match VuGen's own HTML-mode recording (BUG-057)

- Script files (`<script src>`) and files requested by CSS or JavaScript are now listed on the
  page step (VuGen `EXTRARES`, DevWeb `resources: [...]`), as VuGen's own recording lists them.
  Only images and stylesheets named in real page-HTML tags are left to automatic download.
- A file name that merely appears in the page text (inline JavaScript, comments) no longer
  counts as "in the HTML".
- VuGen `EXTRARES` items include `Referer=` only when it differs from the page (e.g. an image
  requested by a CSS file), as VuGen writes them.
- Tool hints, Help and user guides reworded accordingly. Default output is unchanged.
- Also fixed: POST analytics beacons stay their own request (resource lists replay as GET);
  browser-cache hits, failed/cancelled loads and repeated files are no longer scripted (the
  page comment counts them); `data:`/`blob:`/extension URLs are filtered out; iframes named in
  the page HTML download automatically with the page instead of becoming separate steps;
  base64-encoded page HTML is decoded in Script Studio.

##### Added — "Should I include static assets?" guidance in the Recorder, Script Studio and Help

- Recorder: tooltips on the Static Assets / Analytics filters and an ⓘ button that opens the
  guidance under the toolbar. Script Studio: a collapsible hint under Resource Type.
  Help → Recorder: new "Static assets — should I include them?" section; Help → Script Studio
  filter text corrected (static files are not "never relevant").
- Rule: leave static assets out for server/API load; include them for realistic page load and
  for JavaScript-based apps — `downloadHtmlStaticResources` (DevWeb) and `Mode=HTML` (VuGen)
  only download files named in the page HTML; they do not run JavaScript.
- Recorder and Studio user guides, FUNCTIONAL-SPEC and FEATURE-CATALOG updated.

##### Fixed — Static resources belong to their page, not separate requests (BUG-056)

- When static assets or analytics are included (Recorder, Script Studio), CSS, JS, images,
  fonts and beacons are no longer scripted as separate requests. Each one is attached to
  the page that loaded it: resources in the page HTML are downloaded automatically
  (VuGen `Mode=HTML`, DevWeb `downloadHtmlStaticResources`); the rest are listed on the page
  step (VuGen `EXTRARES`, DevWeb `resources: [...]`). DevWeb no longer downloads them twice.
- Script Studio: selecting Img / CSS / JS / Font (or "All") in the resource-type filter now
  actually includes those files — they were always dropped before. Resources used by a
  correlation stay as their own request.
- Default output (static assets excluded) is unchanged.

##### Fixed — Recorder: HTML form POSTs now generated in HTML mode (BUG-055)

- The Recorder tool now writes standard HTML form POSTs (`application/x-www-form-urlencoded`)
  as `web_submit_data` with `ITEMDATA` fields, the same as Script Studio and VuGen's own
  HTML-mode recording, instead of `web_custom_request` with a raw body (URL-mode style).
  JSON, XML, multipart and PUT/PATCH/DELETE requests are unchanged. DevWeb output unchanged.

##### Fixed (BUG-044) — Script Studio: CSRF tokens auto-correlated in single-HAR uploads

CSRF / anti-forgery tokens (`authenticity_token`, `csrf_token`, `__RequestVerificationToken`,
`csrfmiddlewaretoken`, and 11 other well-known field names) were not auto-correlated in
single-HAR Script Studio uploads.

Root cause: The Correlation Advisor Phase 1 only extracts values from JSON response bodies. The
HTML login page that contains `<input type="hidden" name="authenticity_token">` is a Document-type
navigation request and is filtered before Phase 1 runs. Phase 2 (cross-reference) therefore never
finds the token value in its responseValueMap, so no correlation candidate is generated. Two-HAR
diff mode was unaffected because it detects by value CHANGE between sessions, not by source lookup.

Fix: Added Phase 2.5 (`_advCsrfScan`) to `studio-advisor.js`. Scans each request's form body for
fields whose name matches `_CSRF_FIELD_RE` (14 patterns). For each match, backward-scans all
preceding response bodies (including HTML) for the literal token value. Emits high-confidence
boundary-extractor candidates. Integrated into `advisorScan()` between Phase 2 and Phase 3.

Files changed: `src/web/public/studio-advisor.js`

##### Fixed (BUG-043) — Script Studio: login, username and email fields parameterised

Login/username fields (and any other fields matching `PARAM_KEYS_MAP` patterns such as `email`,
`usr`, `user_name`) were not parameterized in generated scripts despite the matching pattern
existing in `PARAM_KEYS_MAP`.

Root cause: In `processField()` inside `detectParams()`, the `corrValues.has(sv)` gate ran before
`matchParamKey(key)`. If the username value (e.g. `"jdoe1"`) was also the value of an
existing correlation (e.g. the same string appeared in a URL path segment that the Advisor had
correlated), the corrValues gate triggered an early return and the param-key check never executed.
The credential field was left hardcoded in the generated script body.

Fix: `isKnownParam = !!matchParamKey(key)` is computed first. Known param fields bypass the
corrValues gate entirely and always emit a `load.params.Username` / `load.params.Password`
substitution. The dynamic-value (isDynamic) gate also uses `isKnownParam` as an override.

Files changed: `src/web/public/studio-codegen.js`

##### Fixed (BUG-042) — Script Studio: current-time timestamps use Date.now()

`timestamp` fields containing a 13-digit millisecond epoch value were generated as
`${getEpochMsDaysAgo(0)}` (returns UTC midnight of the current day) instead of `${Date.now()}`
(current time at runtime).

Root cause: `detectDateSubstitution()` returned `{fn:"getEpochMsDaysAgo", arg:0}` when the value
matched today's date. The helper `getEpochMsDaysAgo(n)` uses `d.setUTCHours(0,0,0,0)`
unconditionally — correct for past days (rewind to start of that UTC day) but wrong for offset=0
(should be current precise time, not midnight).

Fix: Added `if (offsetDays === 0) return { fn: "Date.now", arg: null };` in
`detectDateSubstitution()`. Renders as `Date.now()` with no helper function emitted (`Date.now`
is a JS built-in; `emitDateHelpers()` silently skips it because it has no entry in its `defs` map).

Files changed: `src/web/public/studio-codegen.js`

#### Server, deployment and operations

##### Fixed — converter uploads match what the converter supports (BUG-082, BUG-083)

- Certificate private keys (`.key`) are accepted, so a `.pem` / `.crt` + `.key` pair can be uploaded for mutual
  TLS; both certificate boxes accept the same list as the server, and the JMeter box explains that a Java
  keystore (`.jks`) must be converted to `.p12` first.
- Bruno `.bru` environment files are accepted (the converter already read them; the server refused them).

##### Added — scripts/merge-analytics-db.js (moving from two IIS servers to one)

- One-time merge of the second server's analytics database into the main one: backs up the main
  database first, copies every column except the id, skips records already present (safe to run
  twice), `--dry-run` to preview. Tests: `tests/unit/mergeAnalyticsDb.test.js` (skipped where the
  native better-sqlite3 module cannot load, e.g. a newer local Node; run with the server's Node 20).

##### Fixed (BUG-EXT-013) — Conversion / Recorder / Studio 404 at bare site root

Converting a Postman/Bruno collection (or JMX file) failed with "Conversion Failed — Server
error (404): Not Found" whenever the app was reached at the bare root URL (`/`) instead of
`/converter`. The Recorder and Studio tabs would fail the same way — their iframes couldn't
load either.

Root cause: `POST /convert`, `POST /convert-jmx`, `GET /recorder`, and `GET /studio` were only
registered under the `/converter/*` prefix in `server.js`, while the home page itself renders
at both `/` and `/converter`, and the client's `BASE_PATH` (used to build these request URLs)
is computed from `window.location.pathname` — empty at root, `/converter` under the IIS
virtual directory. Every other route in the file (home, downloads, crypto helper files,
`/status`, `/health`, `/analytics/track`) was already dual-registered at both paths; these
four were the exception.

Fix: registered all four routes at both paths using Express array-path syntax, e.g.
`this.app.post(["/convert", "/converter/convert"], ...)`.

Files changed: `src/web/server.js`

### v2.10.14 — 2026-07-10
- Script Studio usage tracking via POST /analytics/track (tool, protocol, filename, requestCount, correlations)
- Admin dashboard redesigned: icon KPI cards, 3-chart top row (doughnut + bar), gradient trend line, heatmap, top machines/files tables, event log with Correlations column
- Exports: CSV, Excel (6 sheets), Word (.docx), Print/PDF

### v2.10.13 — 2026-07-09
- Deleted dead file VuGen-Script-Studio-app.js (was not loaded by any HTML)
- Fixed DPoP copy bug: removed inverted ! from fs.existsSync in devweb/scriptGenerator.js
- Security hardening: rate limiting, path traversal fix, crypto.randomBytes tokens, helmet(), generic error codes, XSS via JMX/cert fixes, file type allowlist, temp cleanup try/finally, font CDN removed, withTimeout() on conversions
- Concurrency limiter (MAX_CONCURRENT=8) + /converter/status endpoint
- BUG-041: toggleCorrRandSelect() restored from git history into studio-ui.js

### v2.10.12 — June 2026
- BUG-039/038: createJWTFromMap() added to lre-utils.js/dat; 5 formatting defects in generatePerRequestJwtCode fixed

### v2.10.11
- BUG-037: All 3 VuGen generators emit "File=lre-utils.js" in SOURCES (not lre-utils.dat); user setup reduced from 3 to 2 steps

### v2.10.10
- BUG-036: perRequestJwt Map in both generators for multi-JWT collections
- BUG-035: VuGen replaceParameters() _ prefix for JWT output vars fixed (latent bug)

### v2.10.9
- BUG-034: setPattern.lastIndex = 0 before every exec() loop (Node 18+ V8 10+ strict lastIndex)
- BUG-033: injectScriptExtractors() bypasses producedAt < i ordering constraint

### v2.10.8
- REFACTOR-001: refreshJWT() in lre-utils.dat — one web_js_run instead of two ternary calls

### v2.10.7
- BUG-032: load.global.access-token invalid JS → sanitizeVarName() in authenticationHandler.parameterize()
- BUG-031: collection-level Bearer auth now creates extractors — analyzeRequests accepts collection object

### v2.10.6
- BUG-031 (part 1): detectConsumedValues step 6 scans collectionAuth for requests with no per-request auth

### v2.10.5
- BUG-030: VuGen replaceParameters() — correlation targets use plain {name}, not {_name}

### v2.10.4
- BUG-029: PKCS#1 key + PEM corruption fixes in jwt-helper.js; normalisePem() handles 4 corruption modes

### v2.10.3
- BUG-028: VuGen JWT init moved to vuser_init.c; expiry-check refresh ternary in Action.c
