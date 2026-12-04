import { Body, Controller, Header, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { Throttle } from '@nestjs/throttler';
import { AUTH_THROTTLE } from '../throttler/throttle.constants';
import { ApiEnvelope, ApiEnvelopeNoData } from '../common/swagger/api-envelope.decorator';
import {
  AuthTokensResponseDto,
  LoginResponseDto,
  PublicUserResponseDto,
} from './dto/auth-response.dto';

/** Thin HTTP layer for authentication; all logic lives in AuthService. */
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: AUTH_THROTTLE.register })
  @Post('register')
  @ResponseMessage('Registered successfully')
  @ApiOperation({ summary: 'Create an attendee or organizer account' })
  @ApiEnvelope(PublicUserResponseDto, { status: 201 })
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Public()
  @Throttle({ default: AUTH_THROTTLE.register })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ResponseMessage('Logged in successfully')
  @ApiOperation({ summary: 'Exchange credentials for an access and refresh token' })
  @ApiEnvelope(LoginResponseDto)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  // Public on purpose: the access token has expired by the time this is called.
  @Public()
  @Throttle({ default: AUTH_THROTTLE.register })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ResponseMessage('Token refreshed successfully')
  @ApiOperation({ summary: 'Rotate the refresh token and get a new access token' })
  @ApiEnvelope(AuthTokensResponseDto)
  refresh(@Body() dto: RefreshTokenDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Logged out successfully')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke the session and blacklist the current access token' })
  @ApiEnvelopeNoData()
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RefreshTokenDto,
  ): Promise<void> {
    await this.auth.logout(user, dto.refreshToken);
  }
}