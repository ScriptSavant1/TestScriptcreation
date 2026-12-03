'use strict';

/**
 * Claims of a JWT built by a Groovy / Java script (JMeter JSR223): src/analyzers/javaJwtClaims.js, and how customScriptParser uses it.
 * One script for each way people write one: Nimbus, Auth0, JJWT (old and new), a claims map, Groovy strings, variables and joined text.
 */

const J = require('../../src/analyzers/javaJwtClaims');
const CustomScriptParser = require('../../src/analyzers/customScriptParser');

const NIMBUS = `
import com.nimbusds.jose.*
import com.nimbusds.jwt.*
def clientId = vars.get("CLIENT_ID")
def aud = "https://" + vars.get("HOST") + "/oauth/token"
def pem = vars.get("PRIVATE_KEY")
def claims = new JWTClaimsSet.Builder().issuer(clientId).subject(clientId).audience(aud).claim("scope", vars.get("SCOPE")).claim("tenant", "acme").expirationTime(new Date(System.currentTimeMillis() + 600000)).build()
def header = new JWSHeader.Builder(JWSAlgorithm.PS256).keyID(vars.get("KID")).type(JOSEObjectType.JWT).build()
def signed = new SignedJWT(header, claims)
signed.sign(new RSASSASigner(readKey(pem)))
vars.put("jwt_token", signed.serialize())
`;

describe('Nimbus builder with local variables and joined text', () => {
  const r = J.read(NIMBUS);
  test('claims by the parameter that holds them, the audience as text with its parameter, a fixed claim, the key id and the key', () => {
    expect(r.map).toEqual({
      iss: 'CLIENT_ID', sub: 'CLIENT_ID', _audTemplate: 'https://{HOST}/oauth/token', aud: '_jwt_aud', scope: 'SCOPE',
      literalClaims: { tenant: 'acme' }, kid: 'KID', expOffset: 600, secret: 'PRIVATE_KEY', output: 'jwt_token', exactClaims: true,
    });
    expect(r.notes).toEqual([]);
  });
});

describe('other libraries', () => {
  test('Auth0: with... methods, a key from a property, a lifetime in seconds, the token put under another name', () => {
    const r = J.read(`
      String pem = props.get("signing_pem")
      String token = JWT.create().withIssuer(vars.get("iss_p")).withSubject(vars.get("sub_p")).withAudience(vars.get("aud_p"))
          .withKeyId(vars.get("kid_p")).withClaim("scope", vars.get("scope_p")).withExpiresAt(Date.from(Instant.now().plusSeconds(300)))
          .sign(Algorithm.RSA256(null, key))
      vars.put("assertion", token)`);
    expect(r.map).toEqual({ iss: 'iss_p', sub: 'sub_p', aud: 'aud_p', kid: 'kid_p', scope: 'scope_p', expOffset: 300, secret: 'signing_pem', output: 'assertion', exactClaims: true });
  });

  test('JJWT (old methods): setIssuer, a fixed audience, setHeaderParam for the key id, a claim from a property, compact()', () => {
    const r = J.read(`
      def jws = Jwts.builder().setIssuer(vars.get("CLIENT")).setSubject(vars.get("CLIENT")).setAudience("https://auth.example.com/t")
        .setHeaderParam("kid", vars.get("KID")).claim("cnf", props.get("CNF")).setExpiration(new Date(new Date().getTime() + 5 * 60 * 1000))
        .signWith(key, SignatureAlgorithm.PS256).compact()
      vars.put("jwt", jws)`);
    expect(r.map).toMatchObject({ iss: 'CLIENT', sub: 'CLIENT', _audTemplate: 'https://auth.example.com/t', aud: '_jwt_aud', kid: 'KID', extraClaims: { cnf: 'CNF' }, expOffset: 300, output: 'jwt' });
  });

  test('JJWT (new methods): issuer(), audience().add(), header().keyId()', () => {
    const r = J.read(`
      def jws = Jwts.builder().issuer(vars.get("CLIENT")).audience().add(vars.get("AUD")).and().header().keyId(vars.get("KID")).and().compact()
      vars.put("jws", jws)`);
    expect(r.map).toMatchObject({ iss: 'CLIENT', aud: 'AUD', kid: 'KID', output: 'jws' });
  });

  test('claims put into a map: put("iss", ...), ["sub"] = ..., an audience as a list of one', () => {
    const r = J.read(`
      def payload = [:]
      payload.put("iss", vars.get("CLIENT"))
      payload["sub"] = vars.get("CLIENT")
      payload.put("aud", Arrays.asList(vars.get("AUD")))
      payload.put("scope", "read write")
      vars.put("jwt_token", sign(payload))`);
    expect(r.map).toMatchObject({ iss: 'CLIENT', sub: 'CLIENT', aud: 'AUD', literalClaims: { scope: 'read write' }, output: 'jwt_token' });
  });
});

describe('values', () => {
  test('a Groovy string with ${...} and with $name, and a property or a context call as the source', () => {
    const r = J.read(`
      def host = vars.get("HOST")
      def b = new JWTClaimsSet.Builder().audience("https://\${vars.get('HOST')}/a/\${vars.get("TENANT")}/token").issuer("x-$host").subject(ctx.getVariables().get("SUB")).build()`);
    expect(r.map._audTemplate).toBe('https://{HOST}/a/{TENANT}/token');
    expect(r.map.sub).toBe('SUB');
    expect(r.notes.join(' ')).toMatch(/claim "iss"/);   // text with a parameter is only read for aud
  });

  test('a variable that is set from another variable, .toString() and "as String" around a getter', () => {
    const r = J.read(`
      def a = vars.get("CLIENT").toString()
      def b = a
      def c = (vars.get("SCOPE") as String)
      def x = new JWTClaimsSet.Builder().issuer(b).subject(b).claim("scope", c).build()`);
    expect(r.map).toMatchObject({ iss: 'CLIENT', sub: 'CLIENT', scope: 'SCOPE' });
  });

  test('a fixed standard claim is kept as a fixed claim, not taken for a parameter name', () => {
    const r = J.read(`def x = new JWTClaimsSet.Builder().issuer("fixed-client").subject("fixed-sub").build()`);
    expect(r.map.literalClaims).toEqual({ iss: 'fixed-client', sub: 'fixed-sub' });
    expect(r.map.iss).toBeUndefined();
  });

  test('a value built another way is reported and not guessed; several audiences are not read', () => {
    const r = J.read(`
      def x = new JWTClaimsSet.Builder().issuer(vars.get("CLIENT")).audience(Arrays.asList(vars.get("A1"), vars.get("A2"))).claim("n", makeNonce()).build()`);
    expect(r.map.iss).toBe('CLIENT');
    expect(r.map.aud).toBeUndefined();
    expect(r.map.extraClaims).toBeUndefined();
    expect(r.notes.length).toBe(2);
  });

  test('comments are not read', () => {
    const r = J.read(`
      // .issuer(vars.get("OLD"))
      /* .subject(vars.get("OLD2")) */
      def x = new JWTClaimsSet.Builder().issuer(vars.get("CLIENT")).build()`);
    expect(r.map.iss).toBe('CLIENT');
    expect(r.map.sub).toBeUndefined();
  });

  test('the key id parameter is not taken for the private key, and a header type other than JWT is kept', () => {
    const r = J.read(`
      def h = new JWSHeader.Builder(JWSAlgorithm.PS256).keyID(vars.get("signing_kid")).type(new JOSEObjectType("JWS")).build()
      def k = vars.get("private_key")`);
    expect(r.map).toMatchObject({ kid: 'signing_kid', typ: 'JWS', secret: 'private_key' });
  });
});

describe('what is not read', () => {
  test('a script that has no JWT and no JMeter variable gives nothing; one that only sets variables gives nothing', () => {
    expect(J.read('')).toBeNull();
    expect(J.read(null)).toBeNull();
    expect(J.read('def a = 1 + 2')).toBeNull();
    expect(J.read('vars.put("x", "y")')).toBeNull();
  });

  test('lifetimes', () => {
    expect(J.lifetimeSeconds('new Date(System.currentTimeMillis() + 600000)')).toBe(600);
    expect(J.lifetimeSeconds('new Date(System.currentTimeMillis() + 10 * 60 * 1000)')).toBe(600);
    expect(J.lifetimeSeconds('Date.from(Instant.now().plusSeconds(120))')).toBe(120);
    expect(J.lifetimeSeconds('Date.from(Instant.now().plusMinutes(5))')).toBe(300);
    expect(J.lifetimeSeconds('someDate')).toBeNull();
  });
});

describe('customScriptParser.extractJwtClaimMap', () => {
  test('reads a builder script through the new reader', () => {
    const map = CustomScriptParser.extractJwtClaimMap(NIMBUS);
    expect(map.iss).toBe('CLIENT_ID');
    expect(map.exactClaims).toBe(true);
  });

  test('a script in the style the older steps read keeps exactly what they made (no exactClaims, nothing added)', () => {
    const map = CustomScriptParser.extractJwtClaimMap(`
      String clientID = vars.get("client_id");
      String audience = vars.get("aud");
      attributes.put("iss", clientID);
      attributes.put("aud", audience);
      vars.put("jwt_token", signed.serialize());`);
    expect(map).toMatchObject({ iss: 'client_id', aud: '_jwt_aud', _audTemplate: '{aud}', output: 'jwt_token' });   // what the older steps made
    expect(map.exactClaims).toBeUndefined();
    expect(map.literalClaims).toBeUndefined();
  });

  test('a Postman script is read as before (no Groovy reader involved)', () => {
    const map = CustomScriptParser.extractJwtClaimMap(`
      var header = { alg: "PS256", kid: pm.environment.get("signing_kid") };
      var payload = { iss: pm.environment.get("client_id"), aud: pm.environment.get("token_url") };
      pm.environment.set("jwt_token", jwt);`);
    expect(map).toMatchObject({ kid: 'signing_kid', iss: 'client_id', aud: 'token_url', output: 'jwt_token' });
    expect(map.exactClaims).toBeUndefined();
  });
});
