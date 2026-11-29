import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AlertService } from '../../services/alert.service';
import { TokenService } from '../token.service';
import { CredencialHuella, WebAuthnService } from '../webauthn.service';

@Component({
  selector: 'app-biometric-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './biometric-settings.component.html',
  styleUrl: './biometric-settings.component.scss'
})
export class BiometricSettingsComponent implements OnInit, OnDestroy {

  abierto = false;
  cargando = false;
  activando = false;
  soportado = false;
  esMovil = false;
  credenciales: CredencialHuella[] = [];
  nickname = 'Mi celular';
  contrasena = '';
  error = '';

  private autoPromptHecho = false;

  constructor(
    private webAuthn: WebAuthnService,
    private alert: AlertService,
    private tokenService: TokenService
  ) {}

  ngOnInit(): void {
    this.esMovil = this.webAuthn.esMovil();
    this.soportado = this.webAuthn.soportado();
    if (this.esMovil) {
      void this.maybeAutoOpen();
    }
  }

  ngOnDestroy(): void {
    document.body.style.overflow = '';
  }

  abrir(): void {
    if (!this.esMovil) {
      return;
    }
    this.abierto = true;
    document.body.style.overflow = 'hidden';
    this.cargar();
  }

  cerrar(): void {
    this.abierto = false;
    this.contrasena = '';
    document.body.style.overflow = '';
    if (this.autoPromptHecho) {
      this.marcarPromptVisto();
    }
  }

  activar(): void {
    if (this.activando) {
      return;
    }
    if (!this.contrasena.trim()) {
      this.error = 'Confirma tu contraseña para activar la huella';
      return;
    }
    this.activando = true;
    this.error = '';

    this.webAuthn.registrar(this.nickname, this.contrasena).subscribe({
      next: () => {
        this.activando = false;
        this.contrasena = '';
        this.webAuthn.marcarDispositivo();
        this.marcarPromptVisto();
        this.alert.toastSuccess('Ya puedes entrar con tu huella digital', 'Huella activada');
        this.cargar();
      },
      error: (err) => {
        this.activando = false;
        this.contrasena = '';
        this.error = err?.error?.mensaje || err?.message || 'No se pudo activar la huella';
      }
    });
  }

  revocar(credencial: CredencialHuella): void {
    void this.alert.confirmarEliminacion(
      `¿Quitar el acceso con huella de <strong>${this.escapar(credencial.nickname)}</strong>?`,
      'Revocar dispositivo'
    ).then((ok) => {
      if (!ok) return;
      this.webAuthn.revocar(credencial.id).subscribe({
        next: () => {
          this.alert.toastSuccess('Dispositivo revocado', 'Acceso actualizado');
          this.cargar();
        },
        error: (err) => this.error = err?.error?.mensaje || 'No se pudo revocar el dispositivo'
      });
    });
  }

  private cargar(): void {
    this.cargando = true;
    this.error = '';
    this.webAuthn.listar().subscribe({
      next: (lista) => {
        this.credenciales = lista;
        this.cargando = false;
        if (lista.length === 0) {
          this.webAuthn.olvidarDispositivo();
        }
      },
      error: (err) => {
        this.cargando = false;
        this.error = err?.error?.mensaje || 'No se pudieron cargar tus dispositivos';
      }
    });
  }

  private async maybeAutoOpen(): Promise<void> {
    const id = this.tokenService.getIdUsuario();
    if (!id || localStorage.getItem(`webauthn_prompt_${id}`)) {
      return;
    }
    const disponible = await this.webAuthn.plataformaDisponible();
    if (!disponible) {
      return;
    }
    this.webAuthn.listar().subscribe({
      next: (lista) => {
        if (lista.length === 0 && !this.autoPromptHecho) {
          this.autoPromptHecho = true;
          this.abrir();
        }
      },
      error: () => {
      }
    });
  }

  private marcarPromptVisto(): void {
    const id = this.tokenService.getIdUsuario();
    if (id) {
      localStorage.setItem(`webauthn_prompt_${id}`, '1');
    }
  }

  private escapar(valor: string): string {
    return String(valor || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
