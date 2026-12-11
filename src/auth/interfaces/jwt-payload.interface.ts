export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  type: 'access' | 'refresh' | 'reset';
  pwd?: string;
}

export interface AuthUser {
  id: string;
  email: string;
  role: string;
}
