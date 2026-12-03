import { Type } from 'class-transformer';
import { Body, Controller, Get, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, MinLength, Min, Max } from 'class-validator';
import { Public, Roles } from './auth.guard';
import { AuthService } from './auth.service';

class LoginDto {
  @IsString() @MinLength(1) @MaxLength(100) username: string;
  @IsString() @MinLength(1) @MaxLength(200) password: string;
}
class CreateUserDto {
  @IsString() @MinLength(3) @MaxLength(100) username: string;
  @IsString() @MinLength(14) @MaxLength(200) password: string;
  @IsIn(['ESTUDIANTE', 'COORDINACION', 'EVALUACION', 'DIRECCION', 'ADMIN']) role: string;
  @IsOptional() @IsInt() studentId?: number;
}

class ListUsersDto {
  @IsOptional() @IsString() @MaxLength(100) buscar?: string;
  @IsOptional() @IsIn(['ESTUDIANTE','COORDINACION','EVALUACION','DIRECCION','ADMIN']) rol?: string;
  @IsOptional() @IsIn(['0','1']) activo?: string;
  @Type(()=>Number) @IsInt() @Min(1) page: number = 1;
  @Type(()=>Number) @IsInt() @Min(1) @Max(100) pageSize: number = 10;
}
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}
  @Roles('ADMIN')
  @Get('users')
  listUsers(@Query() query: ListUsersDto) { return this.auth.listUsers(query); }
  @Roles('ADMIN')
  @Get('students-ready-for-account')
  studentsReadyForAccount() {
    return this.auth.getStudentsReadyForAccount();
  }

  @Roles('ADMIN')
  @Post('users')
  createUser(@Body() dto: CreateUserDto) {
    return this.auth.createUser({ username: dto.username, password: dto.password, role: dto.role, studentId: dto.studentId });
  }
  @Public()
  @Post('login')
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) response: any) {
    const { token, csrfToken, user } = await this.auth.login(dto.username, dto.password);
    const cookieOptions = { sameSite: 'lax', secure: (process.env.COOKIE_SECURE === 'true' || (process.env.COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production')), path: '/', maxAge: 8 * 60 * 60 * 1000 };
    response.cookie('mmet_session', token, { ...cookieOptions, httpOnly: true });
    response.cookie('mmet_csrf', csrfToken, { ...cookieOptions, httpOnly: false });
    return { user };
  }

  @Post('logout')
  async logout(@Req() request: any, @Res({ passthrough: true }) response: any) {
    await this.auth.logout(request.sessionToken);
    response.clearCookie('mmet_session', { httpOnly: true, sameSite: 'lax', secure: (process.env.COOKIE_SECURE === 'true' || (process.env.COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production')), path: '/' });
    response.clearCookie('mmet_csrf', { sameSite: 'lax', secure: (process.env.COOKIE_SECURE === 'true' || (process.env.COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production')), path: '/' });
    return { ok: true };
  }

  @Public()
  @Get('me')
  async me(@Req() request: any) {
    const cookie = String(request.headers?.cookie || '')
      .split(';')
      .map((part: string) => part.trim())
      .find((part: string) => part.startsWith('mmet_session='));
    const token = cookie ? decodeURIComponent(cookie.slice('mmet_session='.length)) : undefined;
    if (!token) {
      return { authenticated: false, id_usuario: null, id_estudiante: null, nombre_usuario: null, rol: null };
    }
    try {
      const { id_usuario, id_estudiante, nombre_usuario, rol } = await this.auth.authenticate(token);
      return { authenticated: true, id_usuario, id_estudiante, nombre_usuario, rol };
    } catch {
      return { authenticated: false, id_usuario: null, id_estudiante: null, nombre_usuario: null, rol: null };
    }
  }
}
