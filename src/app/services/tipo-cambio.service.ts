import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface TipoCambio {
  compra: number;
  venta: number;
  fecha: string;
  fuente: string;
}

@Injectable({ providedIn: 'root' })
export class TipoCambioService {

  private readonly URL = `${environment.apiUrl}/api/tipo-cambio`;

  constructor(private http: HttpClient) { }

  obtener(): Observable<TipoCambio> {
    return this.http.get<TipoCambio>(this.URL);
  }
}
