import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, from, switchMap } from 'rxjs';
import { environment } from '../../environments/environment';
import { LoginResponse } from './login.service';

export interface CredencialHuella {
  id: number;
  nickname: string;
  createdAt: string;
  lastUsedAt?: string;
  backupEligible?: boolean;
  backupState?: boolean;
  transports?: string;
}

export interface ResultadoHuella {
  mensaje: string;
}


@Injectable({ providedIn: 'root' })
export class WebAuthnService {

  private readonly URL_LOGIN = `${environment.apiUrl}/api/auth/webauthn`;
  private readonly URL_PERFIL = `${environment.apiUrl}/api/perfil/webauthn`;
  private readonly DEVICE_KEY = 'webauthn_dispositivo';

  constructor(private http: HttpClient) {}

  esMovil(): boolean {
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  }

  soportado(): boolean {
    return !!window.isSecureContext
      && typeof window.PublicKeyCredential !== 'undefined'
      && !!navigator.credentials;
  }

  async plataformaDisponible(): Promise<boolean> {
    if (!this.soportado()) {
      return false;
    }
    try {
      const fn = (window.PublicKeyCredential as any)
        .isUserVerifyingPlatformAuthenticatorAvailable;
      return fn ? await fn.call(window.PublicKeyCredential) : true;
    } catch {
      return false;
    }
  }

  dispositivoRegistrado(): boolean {
    return localStorage.getItem(this.DEVICE_KEY) === '1';
  }

  marcarDispositivo(): void {
    localStorage.setItem(this.DEVICE_KEY, '1');
  }

  olvidarDispositivo(): void {
    localStorage.removeItem(this.DEVICE_KEY);
  }

  registrar(nickname: string | undefined, contrasena: string): Observable<CredencialHuella> {
    return this.http.post<any>(`${this.URL_PERFIL}/registro/opciones`, { contrasena }, {
      withCredentials: true
    }).pipe(
      switchMap((opciones) => from(this.crearCredencial(opciones))),
      switchMap((credential) => this.http.post<CredencialHuella>(
        `${this.URL_PERFIL}/registro/verificar`,
        { credential, nickname: nickname || 'Dispositivo móvil' },
        { withCredentials: true }
      ))
    );
  }

  loginConHuella(username?: string | null): Observable<LoginResponse> {
    const correo = (username || '').trim().toLowerCase();
    return this.http.post<any>(`${this.URL_LOGIN}/login/opciones`, { username: correo || null }, {
      withCredentials: true
    }).pipe(
      switchMap((opciones) => from(this.obtenerCredencial(opciones))),
      switchMap((credential) => this.http.post<LoginResponse>(
        `${this.URL_LOGIN}/login/verificar`,
        { credential },
        { withCredentials: true }
      ))
    );
  }

  listar(): Observable<CredencialHuella[]> {
    return this.http.get<CredencialHuella[]>(`${this.URL_PERFIL}/credenciales`, {
      withCredentials: true
    });
  }

  revocar(id: number): Observable<ResultadoHuella> {
    return this.http.delete<ResultadoHuella>(`${this.URL_PERFIL}/credenciales/${id}`, {
      withCredentials: true
    });
  }


  private async crearCredencial(opciones: any): Promise<any> {
    try {
      const publicKey = this.prepararOpciones(opciones);
      const credencial = await navigator.credentials.create({ publicKey } as any) as any;
      if (!credencial) {
        throw new Error('No se creó la credencial');
      }
      const response = credencial.response;
      return {
        id: credencial.id,
        rawId: this.aBase64Url(credencial.rawId),
        type: credencial.type,
        authenticatorAttachment: credencial.authenticatorAttachment ?? undefined,
        clientExtensionResults: credencial.getClientExtensionResults?.() ?? {},
        response: {
          clientDataJSON: this.aBase64Url(response.clientDataJSON),
          attestationObject: this.aBase64Url(response.attestationObject),
          transports: response.getTransports ? response.getTransports() : []
        }
      };
    } catch (e) {
      throw new Error(this.mensajeError(e, 'No se pudo registrar la huella'));
    }
  }

  private async obtenerCredencial(opciones: any): Promise<any> {
    try {
      const publicKey = this.prepararOpciones(opciones);
      const credencial = await navigator.credentials.get({ publicKey } as any) as any;
      if (!credencial) {
        throw new Error('No se obtuvo la credencial');
      }
      const response = credencial.response;
      return {
        id: credencial.id,
        rawId: this.aBase64Url(credencial.rawId),
        type: credencial.type,
        authenticatorAttachment: credencial.authenticatorAttachment ?? undefined,
        clientExtensionResults: credencial.getClientExtensionResults?.() ?? {},
        response: {
          clientDataJSON: this.aBase64Url(response.clientDataJSON),
          authenticatorData: this.aBase64Url(response.authenticatorData),
          signature: this.aBase64Url(response.signature),
          userHandle: response.userHandle
            ? this.aBase64Url(response.userHandle)
            : undefined
        }
      };
    } catch (e) {
      throw new Error(this.mensajeError(e, 'No se pudo verificar la huella'));
    }
  }

  private prepararOpciones(opciones: any): PublicKeyCredentialCreationOptions {
    const source = opciones?.publicKey ?? opciones;
    const publicKey: any = { ...source };
    publicKey.challenge = this.aBuffer(source.challenge);

    if (source.user) {
      publicKey.user = { ...source.user, id: this.aBuffer(source.user.id) };
    }
    if (Array.isArray(source.excludeCredentials)) {
      publicKey.excludeCredentials = source.excludeCredentials.map((c: any) => ({
        ...c,
        id: this.aBuffer(c.id)
      }));
    }
    if (Array.isArray(source.allowCredentials)) {
      publicKey.allowCredentials = source.allowCredentials.map((c: any) => ({
        ...c,
        id: this.aBuffer(c.id)
      }));
    }
    return publicKey;
  }

  private aBuffer(valor: string): ArrayBuffer {
    const base64 = valor.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + (4 - base64.length % 4) % 4, '=');
    const binario = atob(padded);
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) {
      bytes[i] = binario.charCodeAt(i);
    }
    return bytes.buffer;
  }

  private aBase64Url(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer);
    let binario = '';
    for (let i = 0; i < bytes.length; i++) {
      binario += String.fromCharCode(bytes[i]);
    }
    return btoa(binario)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }

  private mensajeError(error: unknown, fallback: string): string {
    const nombre = (error as any)?.name;
    switch (nombre) {
      case 'NotAllowedError':
        return 'Operación cancelada o tiempo de espera agotado';
      case 'InvalidStateError':
        return 'Este dispositivo ya está registrado';
      case 'NotSupportedError':
        return 'Este dispositivo no permite acceso con huella en este navegador';
      case 'SecurityError':
        return 'El sitio debe abrirse con HTTPS para usar la huella';
      case 'AbortError':
        return 'Operación cancelada';
      default:
        return (error as any)?.message || fallback;
    }
  }
}
