/** Client-side Meta tracking context extracted from the HTTP request and request body. */
export interface MetaContextDto {
  fbp?: string;
  fbc?: string;
  clientIp?: string;
  userAgent?: string;
}
