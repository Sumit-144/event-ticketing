import { ApiProperty } from '@nestjs/swagger';
import { Role } from '../../../generated/prisma/client';

/** Mirrors `PublicUser` in auth.service.ts. */
export class PublicUserResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ format: 'email' })
  email!: string;

  @ApiProperty({ enum: Role, enumName: 'Role' })
  role!: Role;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

/** Mirrors `AuthTokens`; also what `POST /auth/refresh` returns. */
export class AuthTokensResponseDto {
  @ApiProperty({ description: 'Short-lived JWT; send as a Bearer token.' })
  accessToken!: string;

  @ApiProperty({ description: 'Opaque, single-use token; rotated on every refresh.' })
  refreshToken!: string;
}

/** Mirrors `AuthTokens & { user: PublicUser }`. */
export class LoginResponseDto extends AuthTokensResponseDto {
  @ApiProperty({ type: PublicUserResponseDto })
  user!: PublicUserResponseDto;
}