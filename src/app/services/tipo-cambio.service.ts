import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { EMPTY, Observable, catchError, concat, of, retry, tap, throwError } from 'rxjs';
import { environment } from '../../environments/environment';

export interface TipoCambio {
  compra: number;
  venta: number;
  fecha: string;
  fuente: string;
  fechaVenta?: string;
}

export interface TipoCambioVenta {
  venta: number;
  fechaVenta: string;
  fechaEsperada: string;
  requiereConfirmacion: boolean;
  fuente: string;
}

@Injectable({ providedIn: 'root' })
export class TipoCambioService {

  private readonly URL = `${environment.apiUrl}/api/tipo-cambio`;
  private readonly CACHE_KEY = 'tipoCambioCompra';

  constructor(private http: HttpClient) { }

  obtener(): Observable<TipoCambio> {
    const cache = this.leerCache();
    const reciente = !!cache && Date.now() - cache.cachedAt < 24 * 60 * 60 * 1000;
    const fresh$ = this.http.get<TipoCambio>(this.URL).pipe(
      retry({ count: 1, delay: 700 }),
      tap((t) => this.guardarCache(t)),
      catchError((err) => {
        if (!cache) return throwError(() => err);
        return reciente ? EMPTY : of(cache.data);
      })
    );
    return reciente && cache ? concat(of(cache.data), fresh$) : fresh$;
  }

  private leerCache(): { data: TipoCambio; cachedAt: number } | null {
    try {
      const raw = localStorage.getItem(this.CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const compra = Number(parsed?.data?.compra);
      if (!Number.isFinite(compra) || compra <= 0) return null;
      return {
        data: {
          compra,
          venta: Number(parsed.data.venta) || 0,
          fecha: String(parsed.data.fecha || ''),
          fuente: String(parsed.data.fuente || '')
        },
        cachedAt: Number(parsed.cachedAt) || 0
      };
    } catch {
      return null;
    }
  }

  private guardarCache(t: TipoCambio): void {
    if (!t || !Number.isFinite(Number(t.compra))) return;
    try {
      localStorage.setItem(this.CACHE_KEY, JSON.stringify({
        data: {
          compra: Number(t.compra),
          venta: Number(t.venta) || 0,
          fecha: t.fecha || '',
          fuente: t.fuente || ''
        },
        cachedAt: Date.now()
      }));
    } catch {
      // localStorage puede no estar disponible (modo privado/cuota).
    }
  }

  obtenerVenta(fecha: string): Observable<TipoCambioVenta> {
    return this.http.get<TipoCambioVenta>(`${this.URL}/venta`, {
      params: { fecha }
    });
  }
}
