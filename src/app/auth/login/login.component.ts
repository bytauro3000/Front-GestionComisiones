import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { LoginService, LoginRequest } from '../login.service';
import { jwtDecode } from 'jwt-decode';
import { TokenService } from '../token.service';
import { TokenRefreshService } from '../token-refresh.service';
import { AlertService } from '../../services/alert.service';
import { Title } from '@angular/platform-browser';
import { WebAuthnService } from '../webauthn.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './login.html',
  styleUrls: ['./login.scss']
})
export class LoginComponent implements OnInit, OnDestroy {
  loginRequest: LoginRequest = {
    correo: '',
    contrasena: ''
  };
  recordar: boolean = false;
  verContrasena: boolean = false;
  cargando: boolean = false;
  procesandoHuella: boolean = false;
  mostrarHuella: boolean = false;
  sheetHuellaAbierto: boolean = false;
  errorHuella: string = '';
  private sheetTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private loginService: LoginService,
    private router: Router,
    private tokenService: TokenService,
    private alert: AlertService,
    private titleService: Title,
    private tokenRefreshService: TokenRefreshService,
    private webAuthn: WebAuthnService
  ) {}

  ngOnInit(): void {
    this.titleService.setTitle('Iniciar Sesión | Closure');
    const correoGuardado = localStorage.getItem('remembered_email');
    if (correoGuardado) {
      this.loginRequest.correo = correoGuardado;
      this.recordar = true;
    }
    this.mostrarHuella = this.webAuthn.esMovil()
      && this.webAuthn.soportado()
      && this.webAuthn.dispositivoRegistrado();
    if (this.mostrarHuella) {
      this.sheetTimer = setTimeout(() => this.abrirSheetHuella(), 250);
    }
  }

  ngOnDestroy(): void {
    if (this.sheetTimer) {
      clearTimeout(this.sheetTimer);
    }
    document.body.style.overflow = '';
  }

  abrirSheetHuella(): void {
    this.sheetHuellaAbierto = true;
    document.body.style.overflow = 'hidden';
  }

  cerrarSheetHuella(): void {
    this.sheetHuellaAbierto = false;
    this.errorHuella = '';
    document.body.style.overflow = '';
  }

  togglePassword(): void {
    this.verContrasena = !this.verContrasena;
  }

  onLogin(): void {
    if (this.cargando) return;
    this.cargando = true;
    this.tokenService.removeToken();

    this.loginService.login(this.loginRequest).subscribe({
      next: (response) => {
        if (this.recordar) {
          localStorage.setItem('remembered_email', this.loginRequest.correo);
        } else {
          localStorage.removeItem('remembered_email');
        }

        this.finalizarSesion(response);
        this.cargando = false;
      },
      error: (err) => {
        console.error('Login fallido:', err);
        this.cargando = false;
        const mensaje = err?.error?.mensaje || 'Correo o contraseña incorrectos';
        this.alert.toastError(mensaje, 'Error de Acceso', {
          timeOut: 3000,
          progressBar: true,
          positionClass: 'toast-top-right'
        });
      }
    });
  }

  onLoginHuella(): void {
    if (this.procesandoHuella || this.cargando) {
      return;
    }
    this.procesandoHuella = true;
    this.errorHuella = '';
    this.tokenService.removeToken();

    this.webAuthn.loginConHuella().subscribe({
      next: (response) => {
        this.webAuthn.marcarDispositivo();
        this.sheetHuellaAbierto = false;
        this.procesandoHuella = false;
        this.finalizarSesion(response);
      },
      error: (err) => {
        this.procesandoHuella = false;
        this.errorHuella = err?.message || 'No se pudo verificar la huella';
      }
    });
  }

  private finalizarSesion(response: any): void {
    this.sheetHuellaAbierto = false;
    document.body.style.overflow = '';
    this.tokenService.setToken(response.token);
    this.tokenRefreshService.scheduleNext();

    const decodedToken: any = jwtDecode(response.token);
    const userRole = decodedToken.rol;

    this.alert.toastSuccess('¡Bienvenido al sistema!', 'Acceso Exitoso');

    if (userRole === 'ROLE_ADMINISTRADOR') {
      this.router.navigate(['/admin/inicio']);
    } else if (userRole === 'ROLE_VENDEDOR' || userRole === 'ROLE_VENDEDOR_ASOCIADO') {
      this.router.navigate(['/vendedor/inicio']);
    } else {
      this.router.navigate(['/']);
    }
  }
}
