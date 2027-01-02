import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface CuentaBancaria {
  banco: string;
  tipoCuenta?: string;
  numeroCuenta: string;
  cci?: string;
}

export interface DocumentoAdjunto {
  id?: number;
  tipo: string;
  etiqueta: string;
  nombreArchivo: string;
  fechaRegistro?: string;
}

export interface EmpresaQr {
  id?: number;
  tipo: string;
  etiqueta?: string;
  publicToken?: string;
  fechaRegistro?: string;
}

export interface Empresa {
  id?: number;
  idVendedor?: number;
  ruc: string;
  razonSocial: string;
  nombreComercial?: string;
  direccion?: string;
  distrito?: string;
  provincia?: string;
  departamento?: string;
  telefono?: string;
  correo?: string;
  cuentas?: CuentaBancaria[];
  documentos?: DocumentoAdjunto[];
  qrPagos?: EmpresaQr[];
  fechaRegistro?: string;
}

@Injectable({ providedIn: 'root' })
export class EmpresaService {

  private readonly URL = `${environment.apiUrl}/api/empresas`;

  constructor(private http: HttpClient) { }

  listar(): Observable<Empresa[]> {
    return this.http.get<Empresa[]>(this.URL);
  }

  obtener(id: number): Observable<Empresa> {
    return this.http.get<Empresa>(`${this.URL}/${id}`);
  }

  crear(dto: Empresa): Observable<Empresa> {
    return this.http.post<Empresa>(this.URL, dto);
  }

  editar(id: number, dto: Empresa): Observable<Empresa> {
    return this.http.put<Empresa>(`${this.URL}/${id}`, dto);
  }

  eliminar(id: number): Observable<void> {
    return this.http.delete<void>(`${this.URL}/${id}`);
  }

  // ── Documentos PDF de la empresa ──────────────────────────────────────────

  subirDocumento(id: number, tipo: string, archivo: File): Observable<Empresa> {
    const datos = new FormData();
    datos.append('archivo', archivo);
    return this.http.post<Empresa>(`${this.URL}/${id}/documentos/${tipo}`, datos);
  }

  descargarDocumento(id: number, tipo: string): Observable<Blob> {
    return this.http.get(`${this.URL}/${id}/documentos/${tipo}/archivo`, { responseType: 'blob' });
  }

  eliminarDocumento(id: number, tipo: string): Observable<Empresa> {
    return this.http.delete<Empresa>(`${this.URL}/${id}/documentos/${tipo}`);
  }

  // ── QR de pago (Plin / Yape) ──────────────────────────────────────────────

  subirQr(id: number, tipo: string, archivo: File): Observable<Empresa> {
    const datos = new FormData();
    datos.append('archivo', archivo);
    return this.http.post<Empresa>(`${this.URL}/${id}/qr/${tipo}`, datos);
  }

  descargarQr(id: number, tipo: string): Observable<Blob> {
    return this.http.get(`${this.URL}/${id}/qr/${tipo}/imagen`, { responseType: 'blob' });
  }

  eliminarQr(id: number, tipo: string): Observable<Empresa> {
    return this.http.delete<Empresa>(`${this.URL}/${id}/qr/${tipo}`);
  }
}
