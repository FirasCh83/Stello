import { PrismaClient } from '@prisma/client';
import { email } from '../server/src/lib.js';
import '../server/src/config.js';
const mail = email.parse(process.argv[2]);
const db = new PrismaClient();
try {
  await db.$transaction(async (tx) => {
    const u = await tx.user.findUniqueOrThrow({ where: { email: mail } });
    if (!u.verifiedAt || u.status !== 'ACTIVE')
      throw Error('Verify the active account before promotion');
    await tx.user.update({ where: { id: u.id }, data: { role: 'ADMIN' } });
    await tx.session.deleteMany({ where: { userId: u.id } });
    await tx.auditLog.create({
      data: { action: 'OPERATOR_CLI_ADMIN_GRANT', target: u.id },
    });
  });
  console.log('Admin role granted by operator. Sign in again.');
} finally {
  await db.$disconnect();
}
