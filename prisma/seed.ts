import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { parseConfig } from '../server/src/config.js';
import { privateBucket } from '../server/src/providers/storage.js';
import { scan } from '../server/src/providers/file-policy.js';
const c = parseConfig(process.env);
if (c.NODE_ENV === 'production') throw Error('Demonstration seed disabled in production');
const db = new PrismaClient();
try {
  const email = 'demo-studio@example.test';
  const previous = await db.user.findUnique({ where: { email } });
  if (previous) {
    console.log('Demo seed already exists. No changes.');
  } else {
    const contents = Buffer.from(
      'STELLO DEMONSTRATION RESOURCE\n\nThree prompts for planning an independent creative project.\n1. Who is it for?\n2. What does it deliver?\n3. How will you test it?\n',
    );
    const key = 'demo/' + randomBytes(16).toString('hex'),
      storage = privateBucket(c);
    const scanned = await scan(c, contents);
    await storage.put(key, contents, 'text/plain');
    try {
      await db.user.create({
        data: {
          email,
          passwordHash: await argon2.hash(randomBytes(32).toString('hex'), { type: argon2.argon2id }),
          verifiedAt: new Date(),
          profile: {
            create: {
              username: 'demo-studio',
              displayName: 'Demo Studio',
              bio: 'Illustrative seeded creator — no real customer or sales claims.',
              subscription: { create: {} },
              store: {
                create: {
                  name: 'Sample creator shelf',
                  theme: 'ATELIER',
                  published: true,
                  products: {
                    create: {
                      title: 'Project prompts · demo',
                      slug: 'project-prompts',
                      description: 'A demonstration text resource for creative planning.',
                      kind: 'RESOURCE',
                      price: 7500,
                      status: 'PUBLISHED',
                      files: {
                        create: {
                          key,
                          filename: 'creative-prompts.txt',
                          mime: 'text/plain',
                          size: contents.length,
                          scanned,
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      });
      console.log(
        'Created /demo-studio (labeled demo). No orders, sales or known credentials were seeded.',
      );
    } catch (e) {
      await storage.remove(key);
      throw e;
    }
  }
} finally {
  await db.$disconnect();
}
