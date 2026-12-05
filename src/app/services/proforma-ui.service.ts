import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';

export interface LoteProformaSeleccion {
  idLote: number;
  idEmpresa?: number | null;
  idProyecto?: number | null;
  precio?: number | null;
  inicial?: number | null;
  numCuotas?: number | null;
  manzana?: string;
  numero?: string | number;
}

/**
 * Coordina la apertura del modal "Nueva proforma" desde cualquier parte
 * (por ejemplo, el botón flotante global del layout del vendedor) y permite
 * precargar lotes seleccionados desde el plano.
 */
@Injectable({ providedIn: 'root' })
export class ProformaUiService {

  private readonly nuevaSubject = new Subject<void>();
  private pendiente = false;
  private lotesPendientes: LoteProformaSeleccion[] | null = null;

  /** Solicita abrir el modal de nueva proforma. */
  solicitarNueva(): void {
    this.lotesPendientes = null;
    this.pendiente = true;
    this.nuevaSubject.next();
  }

  /** Solicita abrir una nueva proforma con lotes ya seleccionados. */
  solicitarNuevaConLotes(lotes: LoteProformaSeleccion[]): void {
    this.lotesPendientes = lotes;
    this.pendiente = true;
    this.nuevaSubject.next();
  }

  /** Handler para componentes que ya están montados. */
  onNueva(): Observable<void> {
    return this.nuevaSubject.asObservable();
  }

  consumirLotesPendientes(): LoteProformaSeleccion[] | null {
    const lotes = this.lotesPendientes;
    this.lotesPendientes = null;
    return lotes;
  }

  /** true una sola vez si quedó una solicitud pendiente (al navegar). */
  consumirPendiente(): boolean {
    const valor = this.pendiente;
    this.pendiente = false;
    return valor;
  }
}
