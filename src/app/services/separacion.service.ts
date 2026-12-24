import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface SeparacionLote {
  idLote: number;
  empresaNombre?: string | null;
  programa?: string | null;
  nombrePrograma?: string | null;
  manzana?: string | null;
  numero?: string | null;
  areaM2?: number | null;
  precioM2?: number | null;
  precio: number;
  inicial?: number | null;
  numCuotas?: number | null;
}

export interface Separacion {
  id: number;
  numero: string;
  fechaSeparacion: string;
  fechaVence: string | null;
  idCliente?: number | null;
  clienteNombres?: string | null;
  clienteDocumento?: string | null;
  clienteTelefono?: string | null;
  monto: number;
  plazoDias?: number | null;
  moneda?: string | null;
  nota?: string | null;
  ajena: boolean;
  idVendedorAsociado?: number | null;
  vendedorNombre?: string | null;
  estado: string;
  idVenta?: number | null;
  publicToken?: string | null;
  fechaRegistro?: string | null;
  lotes: SeparacionLote[];
}

export interface SeparacionLoteCrear {
  idLote: number;
  inicial?: number | null;
  numCuotas?: number | null;
}

export interface SeparacionCrear {
  fechaSeparacion?: string | null;
  fechaVence?: string | null;
  idCliente?: number | null;
  clienteNombres?: string | null;
  clienteDocumento?: string | null;
  clienteTelefono?: string | null;
  monto: number;
  plazoDias?: number | null;
  moneda?: string | null;
  nota?: string | null;
  ajena: boolean;
  idVendedorAsociado?: number | null;
  lotes: SeparacionLoteCrear[];
}

export interface SeparacionEditar {
  fechaSeparacion?: string | null;
  fechaVence?: string | null;
  idCliente?: number | null;
  clienteNombres?: string | null;
  clienteDocumento?: string | null;
  clienteTelefono?: string | null;
  monto: number;
  plazoDias?: number | null;
  moneda?: string | null;
  nota?: string | null;
  ajena: boolean;
  idVendedorAsociado?: number | null;
  lotes?: SeparacionLoteCrear[];
}

@Injectable({ providedIn: 'root' })
export class SeparacionService {

  private readonly URL = `${environment.apiUrl}/api/separaciones`;

  constructor(private http: HttpClient) { }

  listar(): Observable<Separacion[]> {
    return this.http.get<Separacion[]>(this.URL);
  }

  obtener(id: number): Observable<Separacion> {
    return this.http.get<Separacion>(`${this.URL}/${id}`);
  }

  crear(dto: SeparacionCrear): Observable<Separacion> {
    return this.http.post<Separacion>(this.URL, dto);
  }

  editar(id: number, dto: SeparacionEditar): Observable<Separacion> {
    return this.http.put<Separacion>(`${this.URL}/${id}`, dto);
  }

  anular(id: number): Observable<void> {
    return this.http.delete<void>(`${this.URL}/${id}`);
  }

  pdf(id: number): Observable<Blob> {
    return this.http.get(`${this.URL}/${id}/pdf`, { responseType: 'blob' });
  }

  urlPdfPublico(token: string): string {
    return `${environment.apiUrl}/api/separaciones/pdf-publico/${token}`;
  }
}
