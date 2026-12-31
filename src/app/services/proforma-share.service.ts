import { Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { DetalleProforma, Proforma, ProformaService } from './proforma.service';
import { Lote } from './lote.service';

/**
 * Centraliza el texto, el enlace público y la descarga/compartido de
 * proformas. Lo usan tanto la lista de proformas como la emisión desde el plano.
 */
@Injectable({ providedIn: 'root' })
export class ProformaShareService {

  constructor(private proformaService: ProformaService) { }

  /** URL pública del PDF (sin login) a partir del token no adivinable. */
  urlPdfPublico(p: Proforma): string {
    return p.publicToken
      ? `${environment.apiUrl}/api/proformas/pdf-publico/${p.publicToken}`
      : '';
  }

  urlPublica(p: Proforma): string {
    if (!p.publicToken) return '';
    const base = this.basePublica();
    const numero = p.numero ? `?n=${encodeURIComponent(p.numero)}` : '';
    return `${base}/p/${encodeURIComponent(p.publicToken)}${numero}`;
  }

  /** Abre WhatsApp con el enlace público de la proforma. Devuelve false si no hay celular. */
  abrirWhatsApp(
    p: Proforma,
    telefono?: string,
    clienteNombre?: string,
    lotes: Lote[] = []
  ): boolean {
    const numero = this.normalizarTelefono(telefono);
    const enlace = this.urlPublica(p);
    const texto = enlace || this.textoProforma(p, clienteNombre, lotes);
    const url = numero
      ? `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`
      : `https://wa.me/?text=${encodeURIComponent(texto)}`;
    window.open(url, '_blank');
    return !!numero;
  }

  descargarPdf(p: Proforma, onError?: () => void): void {
    if (!p.id) return;
    this.proformaService.descargarPdf(p.id).subscribe({
      next: (blob) => this.guardarBlob(blob, `Proforma-${p.numero || p.id}.pdf`),
      error: () => onError?.()
    });
  }

  /**
   * Comparte el PDF como archivo mediante Web Share (móvil). Devuelve false
   * cuando el navegador no soporta compartir archivos.
   */
  async compartirPdf(p: Proforma): Promise<boolean> {
    if (!p.id || typeof navigator === 'undefined' || !navigator.share) {
      return false;
    }
    try {
      const blob = await firstValueFrom(this.proformaService.descargarPdf(p.id));
      if (!blob) return false;
      const file = new File(
        [blob],
        `Proforma-${p.numero || p.id}.pdf`,
        { type: 'application/pdf' }
      );
      if (navigator.canShare && !navigator.canShare({ files: [file] })) {
        return false;
      }
      await navigator.share({
        title: `Proforma ${p.numero || ''}`.trim(),
        files: [file]
      });
      return true;
    } catch {
      return false;
    }
  }

  /** Texto legible con el resumen y el enlace al PDF (por si no abre el PDF). */
  textoProforma(
    p: Proforma,
    clienteNombre?: string,
    lotes: Lote[] = []
  ): string {
    const r = this.resumenPago(p, lotes);
    const lineas = (p.detalles || []).map(d => {
      const lote = lotes.find(l => l.id === d.idLote);
      const descripcion = d.descripcion
        || (lote ? `Mz. ${lote.manzana} Lt. ${lote.numero}` : 'Lote');
      const ini = this.inicialDetalle(d, lotes);
      return `• ${descripcion} — USD ${this.moneda(d.precioUnitario)}`
        + (ini > 0 ? ` · Inicial USD ${this.moneda(ini)}` : '');
    }).join('\n');
    const enlace = this.urlPdfPublico(p);
    const fecha = p.fecha ? new Date(p.fecha).toLocaleDateString('es-PE') : '—';
    const cuota = r.cuotas > 0
      ? `*Cuota aprox.:* USD ${this.moneda(r.cuota)} × ${r.cuotas} letras`
      : '';

    return [
      `*PROFORMA ${p.numero || ''}*`,
      `Cliente: ${clienteNombre || 'Cliente'}`,
      `Fecha: ${fecha}`,
      '',
      lineas,
      '',
      `*Total:* USD ${this.moneda(r.total)}`,
      `*Inicial:* USD ${this.moneda(r.inicial)}`,
      `*Saldo:* USD ${this.moneda(r.saldo)}`,
      cuota,
      enlace ? `\nVer PDF: ${enlace}` : '',
      '',
      '_Closure_'
    ].filter(l => l !== '').join('\n');
  }

  private basePublica(): string {
    if (typeof window !== 'undefined' && window.location.hostname
        && !window.location.hostname.startsWith('localhost')
        && window.location.hostname !== '127.0.0.1') {
      return window.location.origin;
    }
    return 'https://inmo-ventas.vercel.app';
  }

  normalizarTelefono(telefono?: string): string {
    const primero = (telefono || '').split(',')[0].replace(/\D/g, '');
    if (!primero) return '';
    if (primero.length === 9) return '51' + primero;
    return primero;
  }

  private inicialDetalle(d: DetalleProforma, lotes: Lote[]): number {
    if (d.inicial != null) return Number(d.inicial);
    return Number(lotes.find(l => l.id === d.idLote)?.inicial) || 0;
  }

  private resumenPago(p: Proforma, lotes: Lote[]): {
    total: number; inicial: number; saldo: number; cuotas: number; cuota: number;
  } {
    const total = Number(p.total) || 0;
    const inicial = (p.detalles || [])
      .reduce((s, d) => s + this.inicialDetalle(d, lotes), 0);
    const saldo = Math.max(0, total - inicial);
    const cuotasList = (p.detalles || [])
      .map(d => d.numCuotas != null
        ? Number(d.numCuotas)
        : (lotes.find(l => l.id === d.idLote)?.numCuotas ?? 0))
      .filter(n => n > 0);
    const cuotas = cuotasList.length ? Math.max(...cuotasList) : 0;
    const cuota = cuotas > 0 ? Math.floor(saldo / cuotas) : 0;
    return { total, inicial, saldo, cuotas, cuota };
  }

  private moneda(valor?: number | null): string {
    return new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(Number(valor) || 0);
  }

  private guardarBlob(blob: Blob, nombre: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    a.click();
    URL.revokeObjectURL(url);
  }
}
