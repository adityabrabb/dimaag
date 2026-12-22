// Keys must never reach a note or a prompt. Ordinary words must survive.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hideSecrets } from '../src/core/secrets';

// ----- built from parts so that secret scanners ignore this file
const FAKE = 'abcdefghij0123456789ABCDEFGHIJ0123456789';
const KEYS = {
   anthropic: `sk-${'ant'}-api03-${FAKE}`,
   github: `gh${'p'}_${FAKE}`,
   google: `AI${'za'}${FAKE}`,
   aws: `AK${'IA'}ABCDEFGHIJKLMNOP`,
   slack: `xo${'xb'}-123456789012-${FAKE}`,
   stripe: `sk_${'live'}_${FAKE}`,
   telegram: `123456789:A${'A'}${FAKE}`,
};

for (const [name, key] of Object.entries(KEYS)) {
   test(`masks a ${name} key`, () => {
      const out = hideSecrets(`use ${key} for this`);
      assert.ok(!out.includes(FAKE.slice(0, 16)), out);
      assert.match(out, /^use .*secret removed.* for this$/);
   });
}

test('masks labelled values but keeps the label', () => {
   assert.equal(hideSecrets('password: hunter2x'),
      'password: [secret removed]');
   assert.equal(hideSecrets('API_KEY="q8w7e6r5t4"'),
      'API_KEY="[secret removed]"');
   assert.equal(hideSecrets('the otp is 482913'),
      'the otp is [secret removed]');
});

test('masks logins inside addresses', () => {
   assert.equal(hideSecrets('postgres://mira:s3cr3t@db.local/app'),
      'postgres://mira:[secret removed]@db.local/app');
});

test('leaves ordinary sentences alone', () => {
   const fine = 'The token is missing, so the password field stays empty. '
      + 'Pin the menu to the top.';
   assert.equal(hideSecrets(fine), fine);
});

test('masks every way a password is really written', () => {
   const VALUE = 'mango-tree-44';
   const lines = [`DB_PASSWORD=${VALUE}`, `AWS_SECRET_ACCESS_KEY=${VALUE}`,
      `MY_API_KEY=${VALUE}`, `STRIPE_TOKEN: ${VALUE}`, `passwords: ${VALUE}`,
      `{"dbPassword":"${VALUE}"}`, `{\\"password\\":\\"${VALUE}\\"}`,
      `wifi password - ${VALUE}`, `The wifi password is: ${VALUE}`,
      `the password for the wifi is ${VALUE}`, `**Password:** ${VALUE}`,
      `**Password**: ${VALUE}`, `\`API_KEY\`: ${VALUE}`,
      `| Password | ${VALUE} |`, `mysql -u root --password ${VALUE} shop`,
      `machine git.example login mira password ${VALUE}`,
      `curl -u mira:${VALUE} https://api.example`,
      `redis://:${VALUE}@cache.example:6379/0`,
      `Authorization: Bearer ${VALUE}`,
      `https://hooks.${'slack'}.com/services/T0/B0/${VALUE}`,
      `mysql -u root -p${VALUE} shop`, `sshpass -p ${VALUE} ssh kite.example`,
      `secret key: ${VALUE}`, `my recovery code is ${VALUE}`,
      `'password' => '${VALUE}'`, `password -> ${VALUE}`,
      `https://api.example/v1?key=${VALUE}&page=2`,
      `user / pass: mira / ${VALUE}`,
      `| Place | Password |\n|---|---|\n| wifi | ${VALUE} |`,
      `Place | **Wifi password**\n--- | :---:\nShop | \`${VALUE}\``];
   for (const line of lines) {
      const out = hideSecrets(line);
      assert.ok(out.includes('[secret removed]'), line);
      assert.ok(!out.includes('mango'), out);
      assert.equal(hideSecrets(out), out);
   }
});

test('masks odd values whole', () => {
   assert.equal(hideSecrets('Password: x9)Kq;2m,Lp.'),
      'Password: [secret removed].');
   assert.equal(hideSecrets('password: $unflower42'),
      'password: [secret removed]');
   assert.equal(hideSecrets('seed phrase: kite rain lamp nine\nNext'),
      'seed phrase: [secret removed]\nNext');
   assert.equal(hideSecrets('DB_PASS=sunflower JWT_SECRET=marigold'),
      'DB_PASS=[secret removed] JWT_SECRET=[secret removed]');
   assert.equal(hideSecrets('otp 482913'), 'otp [secret removed]');
});

test('a password that is a word is still a password', () => {
   assert.equal(hideSecrets('my password is Marigold'),
      'my password is [secret removed]');
   assert.equal(hideSecrets('password: marigold'),
      'password: [secret removed]');
});

test('long text without spaces takes no time', () => {
   const start = performance.now();
   for (const piece of ['a-', 'eyJ-', 'a.b+', 'password:', ' ', '-', '|--',
      'mysql ', '?key=aaaa']) {
      hideSecrets(piece.repeat(100000));
   }
   assert.ok(performance.now() - start < 2000);
});

test('leaves code and counts alone', () => {
   for (const fine of ['password: string', 'token: 4000 per reply',
      'password is required', 'first-pass: done', 'It took 9000 tokens.',
      'password: ${DB_PASSWORD}', 'The secret is patience.',
      'The secret to good tea is patience.', 'PASSWORD=$DB_PASSWORD',
      'The password for the shop is wrong.', 'Pin 12 photos to the wall.',
      'password: process.env.DB_PASSWORD', '| Token | Meaning |',
      '| Model | Tokens |\n|---|---|\n| small | 4000 |',
      '| Token | Meaning |\n|---|---|\n| kite | a toy that flies |',
      'https://docs.example/?key=introduction', 'mysql --port 3306 -p']) {
      assert.equal(hideSecrets(fine), fine);
   }
});

test('masks the keys of smaller services', () => {
   for (const start of [`${'SG'}.${FAKE.slice(0, 22)}.`, `dop${'_v1_'}`,
      `shpat${'_'}`, `pypi${'-'}`, `xai${'-'}`, `r8${'_'}`, `re${'_'}`,
      `Account${'Key='}`]) {
      const out = hideSecrets(`use ${start}${FAKE} here`);
      assert.ok(!out.includes(FAKE) && out.endsWith(' here'), out);
   }
});
