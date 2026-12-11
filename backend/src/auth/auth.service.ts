import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '../../generated/prisma/client';
import { UserRole } from '../../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { comparePassword, hashPassword } from '../common/utils/password.util';
import { compareOtp, generateOtp, hashOtp } from '../common/utils/otp.util';
import { verifyTurnstileToken } from '../common/utils/turnstile.util';
import type { AuthTokenPayload } from '../common/types/auth-token-payload';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import type { OAuthProfile } from './oauth.types';
import type { VerifyOtpDto } from './dto/verify-otp.dto';
import type { RefreshDto } from './dto/refresh.dto';
import type { ResendOtpDto } from './dto/resend-otp.dto';
import type { VerifyEmailDto } from './dto/verify-email.dto';
import type { ResendVerificationDto } from './dto/resend-verification.dto';
import type { ResetPasswordDto } from './dto/reset-password.dto';
import type { ChangePasswordDto } from './dto/change-password.dto';
import type { CreateUserDto } from './dto/create-user.dto';
import type { UpdateUserDto } from './dto/update-user.dto';
import { createHash, randomBytes } from 'node:crypto';
import { RedisService } from '../redis/redis.service';
import { CloudinaryService } from '../cloudinary/cloudinary.service';

export const ACCESS_TOKEN_TTL_SECONDS = 30 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
export const OTP_TTL_SECONDS = 5 * 60;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
const OTP_MAX_ATTEMPTS = 5;
const OTP_ATTEMPT_WINDOW_SECONDS = 15 * 60;
const CHALLENGE_TOKEN_TTL_SECONDS = OTP_TTL_SECONDS;

const safeUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  emailVerified: true,
  avatarUrl: true,
  passwordEnabled: true,
  oauthAccounts: { select: { provider: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly emailService: EmailService,
    private readonly redis: RedisService,
    private readonly cloudinary: CloudinaryService,
  ) {}

  async register(dto: RegisterDto) {
    const turnstileValid = await verifyTurnstileToken(dto.turnstileToken ?? '');
    if (!turnstileValid) throw new BadRequestException('Turnstile verification failed');
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });

    // Keep registration responses identical for existing and new addresses.
    // Do not reveal whether an email is already registered.
    if (existing) {
      return {
        success: true,
        message: 'If registration can proceed, verification instructions will be sent to the supplied email.',
      };
    }

    try {
      const user = await this.prisma.user.create({
        data: {
          name: dto.name.trim(),
          email,
          password: await hashPassword(dto.password),
          role: UserRole.USER,
        },
      });

      await this.issueAndSendOtp(user.id, user.email, 'verify-email');
    } catch (error) {
    
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
        throw error;
      }
    }

    return {
      success: true,
      message: 'If registration can proceed, verification instructions will be sent to the supplied email.',
    };
  }


async login(dto: LoginDto) {
  const email = dto.email.trim().toLowerCase();

  const user = await this.prisma.user.findUnique({
    where: { email },
  });

  if (!user || !(await comparePassword(dto.password, user.password))) {
    throw new UnauthorizedException('Invalid email or password');
  }

  // Email verification temporarily disabled for testing.
  // if (!user.emailVerified) {
  //   throw new ForbiddenException('Please verify your email before logging in');
  // }

  // Admin and Super Admin OTP temporarily disabled.
  // if (user.role !== UserRole.USER) {
  //   await this.issueAndSendOtp(user.id, user.email, 'login');
  //
  //   const challengeToken = this.signToken(
  //     { sub: user.id, email: user.email, name: user.name, role: user.role },
  //     'otp-challenge',
  //     CHALLENGE_TOKEN_TTL_SECONDS,
  //   );
  //
  //   return { challengeToken, requiresOtp: true };
  // }

  // Direct login for all user roles.
  return this.issueSessionTokens(user);
}


  async verifyEmail(dto: VerifyEmailDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new BadRequestException('Invalid email or verification code');
    if (user.emailVerified) return { success: true, message: 'Email is already verified' };
    await this.checkAttemptLimit(user.id);
    if (!user.verificationCode || !user.verificationCodeExpiresAt ||
        user.verificationCodeExpiresAt.getTime() < Date.now() ||
        !compareOtp(dto.otp, user.verificationCode)) {
      await this.recordFailedAttempt(user.id);
      throw new BadRequestException('Invalid or expired verification code');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true, verificationCode: null, verificationCodeExpiresAt: null },
    });
    await this.redis.del(this.otpAttemptKey(user.id));
    return { success: true, message: 'Email verified. You can now log in.' };
  }

  async resendVerification(dto: ResendVerificationDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    // Keep the response neutral so callers cannot use this endpoint to enumerate accounts.
    if (!user || user.emailVerified) {
      return { success: true, message: 'If verification is required, a code has been sent.' };
    }
    this.assertResendAllowed(user.verificationCodeExpiresAt);
    await this.issueAndSendOtp(user.id, user.email, 'verify-email');
    return { success: true, message: 'If verification is required, a code has been sent.' };
  }

  async resendOtp(dto: ResendOtpDto) {
    const payload = this.verifyChallengeToken(dto.challengeToken);
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.role === UserRole.USER) {
      throw new UnauthorizedException('Session expired or invalid');
    }
    this.assertResendAllowed(user.verificationCodeExpiresAt);
    await this.issueAndSendOtp(user.id, user.email, 'login');
    return { success: true, message: 'A new code has been sent.' };
  }

  async verifyOtp(dto: VerifyOtpDto) {
    const payload = this.verifyChallengeToken(dto.challengeToken);
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.role === UserRole.USER) {
      throw new UnauthorizedException('Session expired or invalid');
    }

    await this.checkAttemptLimit(user.id);
    if (!user.verificationCode || !user.verificationCodeExpiresAt ||
        user.verificationCodeExpiresAt.getTime() < Date.now()) {
      // Expiring/resending a code must not reset the account-level attempt window.
      throw new UnauthorizedException('Code expired — request a new one');
    }
    if (!compareOtp(dto.code, user.verificationCode)) {
      await this.recordFailedAttempt(user.id);
      throw new UnauthorizedException('Incorrect code');
    }

    await this.redis.del(this.otpAttemptKey(user.id));
    await this.prisma.user.update({
      where: { id: user.id },
      data: { verificationCode: null, verificationCodeExpiresAt: null },
    });
    return this.issueSessionTokens(user);
  }

  async authenticateOAuthProfile(profile: OAuthProfile) {
    const provider = profile.provider;
    const email = profile.email.trim().toLowerCase();
    if (!email || !profile.providerAccountId || (provider === 'google' && !profile.emailVerified)) {
      throw new UnauthorizedException('The provider did not return a verified email and account identifier');
    }

    const linked = await this.prisma.oAuthAccount.findFirst({
      where: { provider, providerAccountId: profile.providerAccountId },
      include: { user: true },
    });
    if (linked) {
      if (!linked.user.emailVerified) {
        await this.issueAndSendOtp(linked.user.id, linked.user.email, 'verify-email');
        return { requiresEmailVerification: true as const, email: linked.user.email };
      }
      let linkedUser = linked.user;
      if (provider === 'google' && profile.avatarUrl && !linkedUser.avatarPublicId) linkedUser = await this.prisma.user.update({ where: { id: linkedUser.id }, data: { avatarUrl: profile.avatarUrl } });
      return { id: linkedUser.id, name: linkedUser.name, email: linkedUser.email, role: linkedUser.role };
    }

    let user = await this.prisma.user.findUnique({ where: { email } });
    if (user && !user.emailVerified) {
      throw new ConflictException('Verify this email with your existing account before connecting social sign-in');
    }
    if (user && (provider !== 'google' || !profile.emailVerified)) {
      throw new ConflictException('Sign in with your existing method before connecting this social account');
    }

    if (!user) {
      user = await this.prisma.user.create({
        data: {
          name: profile.name.trim() || email.split('@')[0],
          email,
          password: await hashPassword(randomBytes(48).toString('base64url')),
          passwordEnabled: false,
          avatarUrl: provider === 'google' ? profile.avatarUrl ?? null : null,
          role: UserRole.USER,
          emailVerified: profile.emailVerified,
        },
      });
    }

    try {
      await this.prisma.oAuthAccount.create({
        data: { userId: user.id, provider, providerAccountId: profile.providerAccountId },
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      const concurrentLink = await this.prisma.oAuthAccount.findFirst({
        where: { provider, providerAccountId: profile.providerAccountId },
        include: { user: true },
      });
      if (!concurrentLink) throw new ConflictException('This social account is already linked to another user');
      user = concurrentLink.user;
    }

    if (provider === 'google' && profile.avatarUrl && !user.avatarPublicId && user.avatarUrl !== profile.avatarUrl) user = await this.prisma.user.update({ where: { id: user.id }, data: { avatarUrl: profile.avatarUrl } });
    if (!user.emailVerified) {
      await this.issueAndSendOtp(user.id, user.email, 'verify-email');
      return { requiresEmailVerification: true as const, email: user.email };
    }
    return { id: user.id, name: user.name, email: user.email, role: user.role };
  }

  async createOAuthHandoff(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.emailVerified) throw new UnauthorizedException('OAuth account is not ready for sign-in');

    const session = await this.issueSessionTokens(user);
    const code = randomBytes(32).toString('base64url');
    try {
      const stored = await this.redis.client.set(
        'oauth:handoff:' + this.hashToken(code),
        JSON.stringify(session),
        'EX',
        60,
        'NX',
      );
      if (stored !== 'OK') throw new Error('Could not reserve OAuth handoff code');
    } catch {
      throw new ServiceUnavailableException('Could not complete social sign-in');
    }
    return code;
  }

  async exchangeOAuthCode(code: string) {
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(code)) {
      throw new UnauthorizedException('OAuth sign-in code is invalid or expired');
    }
    let payload: unknown;
    try {
      payload = await this.redis.client.call('GETDEL', 'oauth:handoff:' + this.hashToken(code));
    } catch {
      throw new ServiceUnavailableException('Could not complete social sign-in');
    }
    if (typeof payload !== 'string') {
      throw new UnauthorizedException('OAuth sign-in code is invalid or expired');
    }
    try {
      return JSON.parse(payload) as {
        accessToken: string;
        refreshToken: string;
        user: { id: string; name: string; email: string; role: UserRole };
      };
    } catch {
      throw new UnauthorizedException('OAuth sign-in code is invalid or expired');
    }
  }

  async forgetPassword(emailInput: string, turnstileToken?: string) {
    const isTurnstileValid = await verifyTurnstileToken(turnstileToken ?? '');
    if (!isTurnstileValid) throw new BadRequestException('Turnstile verification failed');
    const email = emailInput.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user) {
      // Do not reset the account-level attempt window when issuing another code.
      const code = generateOtp();
      await this.prisma.user.update({
        where: { id: user.id },
        data: { resetToken: hashOtp(code), resetTokenExpiresAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000) },
      });
      await this.emailService.sendOtp(user.email, code, 'reset-password');
    }
    return { success: true, message: 'If the account exists, a password reset code has been sent.' };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new BadRequestException('Invalid or expired reset code');
    await this.checkAttemptLimit(user.id);
    if (!user.resetToken || !user.resetTokenExpiresAt ||
        user.resetTokenExpiresAt.getTime() < Date.now() ||
        !compareOtp(dto.otp, user.resetToken)) {
      await this.recordFailedAttempt(user.id);
      throw new BadRequestException('Invalid or expired reset code');
    }
    const passwordHash = await hashPassword(dto.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { password: passwordHash, passwordEnabled: true, resetToken: null, resetTokenExpiresAt: null,
          verificationCode: null, verificationCodeExpiresAt: null },
      });
      await tx.refreshSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
    await this.redis.del(this.otpAttemptKey(user.id));
    return { success: true, message: 'Password reset successfully.' };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !(await comparePassword(dto.currentPassword, user.password))) {
      throw new BadRequestException('Current password is incorrect');
    }
    const passwordHash = await hashPassword(dto.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { password: passwordHash, passwordEnabled: true, resetToken: null, resetTokenExpiresAt: null },
      });
      await tx.refreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
    return { success: true, message: 'Password changed successfully.' };
  }

  async refresh(dto: RefreshDto) {
    let payload: AuthTokenPayload;
    try {
      payload = this.jwtService.verify<AuthTokenPayload>(dto.refreshToken);
    } catch {
      throw new UnauthorizedException('Refresh token expired or invalid');
    }
    if (payload.purpose !== 'refresh') throw new UnauthorizedException('Wrong token type');
    const tokenHash = this.hashToken(dto.refreshToken);
    const session = await this.prisma.refreshSession.findUnique({ where: { tokenHash } });
    if (!session || session.userId !== payload.sub || session.expiresAt <= new Date()) {
      throw new UnauthorizedException('Refresh token has been revoked or expired');
    }
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.emailVerified) throw new UnauthorizedException('Session expired or invalid');

    const graceMs = 10_000;
    const replayRotatedPair = (rotatedAt: Date | null, replacedByTokenHash: string | null) => {
      if (!rotatedAt || !replacedByTokenHash || Date.now() - rotatedAt.getTime() > graceMs) return null;
      const tokens = this.createTokenPair(user, Math.floor(rotatedAt.getTime() / 1000));
      if (this.hashToken(tokens.refreshToken) !== replacedByTokenHash) return null;
      return { ...tokens, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
    };

    if (session.revokedAt) {
      const replay = replayRotatedPair(session.rotatedAt, session.replacedByTokenHash);
      if (replay) return replay;
      throw new UnauthorizedException('Refresh token has been revoked or expired');
    }

    const now = new Date();
    const issuedAt = Math.floor(now.getTime() / 1000);
    const tokens = this.createTokenPair(user, issuedAt);
    const rotated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.refreshSession.updateMany({
        where: { id: session.id, revokedAt: null, expiresAt: { gt: now } },
        data: { revokedAt: now, rotatedAt: now, replacedByTokenHash: this.hashToken(tokens.refreshToken) },
      });
      if (claimed.count !== 1) return false;
      await tx.refreshSession.create({
        data: { userId: user.id, tokenHash: this.hashToken(tokens.refreshToken), expiresAt: new Date((issuedAt + REFRESH_TOKEN_TTL_SECONDS) * 1000) },
      });
      return true;
    });

    if (!rotated) {
      const latest = await this.prisma.refreshSession.findUnique({ where: { tokenHash } });
      const replay = replayRotatedPair(latest?.rotatedAt ?? null, latest?.replacedByTokenHash ?? null);
      if (replay) return replay;
      throw new UnauthorizedException('Refresh token was already used');
    }
    return { ...tokens, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
  }

  async logout(refreshToken?: string) {
    if (refreshToken) {
      await this.prisma.refreshSession.updateMany({
        where: { tokenHash: this.hashToken(refreshToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return { success: true, message: 'Refresh session revoked. Clear the accessToken and refreshToken cookies.' };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, role: true, emailVerified: true, avatarUrl: true, passwordEnabled: true, oauthAccounts: { select: { provider: true } } },
    });
    if (!user) throw new UnauthorizedException('Session expired or invalid');
    return user;
  }

  async uploadAvatar(userId: string, file: Express.Multer.File) {
    if (!file?.buffer) throw new BadRequestException('Avatar image is required');
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
    if (!allowed.includes(file.mimetype) || file.size > 5 * 1024 * 1024) throw new BadRequestException('Use JPEG, PNG, WEBP or AVIF up to 5MB');
    const current = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, avatarPublicId: true } });
    if (!current) throw new UnauthorizedException('Session expired or invalid');
    const uploaded = await this.cloudinary.uploadImage(file, 'ecommerce/avatars');
    let updated;
    try {
      updated = await this.prisma.user.update({ where: { id: userId }, data: { avatarUrl: uploaded.secure_url, avatarPublicId: uploaded.public_id }, select: { id: true, name: true, email: true, role: true, avatarUrl: true } });
    } catch (error) {
      await this.cloudinary.deleteImage(uploaded.public_id).catch(() => undefined);
      throw error;
    }
    if (current.avatarPublicId && current.avatarPublicId !== uploaded.public_id) await this.cloudinary.deleteImage(current.avatarPublicId).catch(() => undefined);
    return { success: true, data: updated };
  }

  async updateMyProfile(userId: string, name: string) {
    const normalizedName = name.trim();
    if (normalizedName.length < 2 || normalizedName.length > 80) {
      throw new BadRequestException('Name must contain between 2 and 80 characters');
    }
    return this.prisma.user.update({
      where: { id: userId },
      data: { name: normalizedName },
      select: { id: true, name: true, email: true, role: true, emailVerified: true },
    });
  }

  async findAllUsers(params: { search?: string; page?: number; limit?: number }) {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(params.limit) || 10));
    const search = params.search?.trim();
    const where: Prisma.UserWhereInput = search ? {
      OR: [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ],
    } : {};
    const [data, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({ where, select: safeUserSelect, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
      this.prisma.user.count({ where }),
    ]);
    return { success: true, data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  async findOneUser(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: safeUserSelect });
    if (!user) throw new NotFoundException(`User ${id} not found`);
    return user;
  }

  async createUser(dto: CreateUserDto) {
    const email = dto.email.trim().toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ConflictException('A user with this email already exists');
    }
    return this.prisma.user.create({
      data: { name: dto.name.trim(), email, password: await hashPassword(dto.password), role: dto.role ?? UserRole.USER, emailVerified: true },
      select: safeUserSelect,
    });
  }

  async updateUser(id: string, dto: UpdateUserDto) {
    await this.findOneUser(id);
    if (dto.email) {
      const email = dto.email.trim().toLowerCase();
      const duplicate = await this.prisma.user.findUnique({ where: { email } });
      if (duplicate && duplicate.id !== id) throw new ConflictException('A user with this email already exists');
    }
    const passwordHash = dto.password !== undefined ? await hashPassword(dto.password) : undefined;
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.email !== undefined && { email: dto.email.trim().toLowerCase(), emailVerified: false }),
          ...(dto.role !== undefined && { role: dto.role }),
          ...(passwordHash !== undefined && { password: passwordHash, passwordEnabled: true }),
        },
        select: safeUserSelect,
      });
      if (dto.email !== undefined || dto.role !== undefined || dto.password !== undefined) {
        await tx.refreshSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return updated;
    });
  }

  async updateUserRole(id: string, role: UserRole) {
    await this.findOneUser(id);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({ where: { id }, data: { role }, select: safeUserSelect });
      await tx.refreshSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return updated;
    });
  }

  async removeUser(id: string, actorId: string) {
    if (id === actorId) {
      throw new ForbiddenException('You cannot delete your own SUPER_ADMIN account');
    }

    await this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id }, select: { id: true, role: true } });
      if (!target) throw new NotFoundException(`User ${id} not found`);

      if (target.role === UserRole.SUPER_ADMIN) {
        // Lock the existing SUPER_ADMIN rows so concurrent deletions cannot
        // remove the final administrator together.
        await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "users" WHERE "role" = 'SUPER_ADMIN' FOR UPDATE`;
        const count = await tx.user.count({ where: { role: UserRole.SUPER_ADMIN } });
        if (count <= 1) throw new ForbiddenException('The last SUPER_ADMIN account cannot be deleted');
      }
      await tx.user.delete({ where: { id } });
    }, { isolationLevel: 'Serializable' });

    return { success: true };
  }

  private async issueAndSendOtp(userId: string, email: string, purpose: 'verify-email' | 'login') {
    const code = generateOtp();
    await this.prisma.user.update({
      where: { id: userId },
      data: { verificationCode: hashOtp(code), verificationCodeExpiresAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000) },
    });
    await this.emailService.sendOtp(email, code, purpose);
  }

  private assertResendAllowed(expiresAt: Date | null) {
    const issuedAt = expiresAt ? expiresAt.getTime() - OTP_TTL_SECONDS * 1000 : 0;
    const elapsed = (Date.now() - issuedAt) / 1000;
    if (elapsed < OTP_RESEND_COOLDOWN_SECONDS) {
      throw new BadRequestException(`Please wait ${Math.ceil(OTP_RESEND_COOLDOWN_SECONDS - elapsed)}s before requesting another code`);
    }
  }

  private otpAttemptKey(userId: string) {
    return `auth:otp-attempts:${userId}`;
  }

  private async checkAttemptLimit(userId: string) {
    const count = Number(await this.redis.get(this.otpAttemptKey(userId)) ?? 0);
    if (count >= OTP_MAX_ATTEMPTS) {
      throw new ForbiddenException('Too many incorrect attempts. Request a new code.');
    }
  }

  private async recordFailedAttempt(userId: string) {
    const attempts = await this.redis.incrementWithExpiry(this.otpAttemptKey(userId), OTP_ATTEMPT_WINDOW_SECONDS);
    if (attempts > OTP_MAX_ATTEMPTS) {
      throw new ForbiddenException('Too many incorrect attempts. Request a new code.');
    }
  }

  private createTokenPair(user: {
    id: string; email: string; name: string; role: AuthTokenPayload['role'];
  }, issuedAtSeconds?: number) {
    const base = { sub: user.id, email: user.email, name: user.name, role: user.role };
    return {
      accessToken: this.signToken(base, 'access', ACCESS_TOKEN_TTL_SECONDS, issuedAtSeconds),
      refreshToken: this.signToken(base, 'refresh', REFRESH_TOKEN_TTL_SECONDS, issuedAtSeconds),
    };
  }

  private async issueSessionTokens(user: {
    id: string; email: string; name: string; role: AuthTokenPayload['role'];
  }) {
    const tokens = this.createTokenPair(user);
    await this.prisma.refreshSession.create({
      data: {
        userId: user.id,
        tokenHash: this.hashToken(tokens.refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000),
      },
    });
    return { ...tokens, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private signToken(base: Omit<AuthTokenPayload, 'purpose'>, purpose: AuthTokenPayload['purpose'], expiresInSeconds: number, issuedAtSeconds?: number) {
    const payload: AuthTokenPayload = { ...base, purpose, ...(issuedAtSeconds !== undefined ? { iat: issuedAtSeconds } : {}) };
    return this.jwtService.sign(payload, { expiresIn: expiresInSeconds });
  }

  private verifyChallengeToken(token: string): AuthTokenPayload {
    let payload: AuthTokenPayload;
    try {
      payload = this.jwtService.verify<AuthTokenPayload>(token);
    } catch {
      throw new UnauthorizedException('Login session expired — start again');
    }
    if (payload.purpose !== 'otp-challenge') throw new UnauthorizedException('Wrong token type');
    return payload;
  }
}
