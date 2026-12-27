import type { FastifyPluginAsync } from 'fastify';

const meRoutes: FastifyPluginAsync = async app => {
  app.get('/', { preHandler: app.authenticate }, async request => {
    const user = await app.prisma.user.findUnique({
      where: { id: request.authUser!.sub },
      select: { id: true, telegramId: true, username: true, firstName: true, lastName: true, languageCode: true, role: true, status: true, createdAt: true }
    });
    return { user };
  });
};

export default meRoutes;
