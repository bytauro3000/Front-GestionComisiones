import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin, Observable, firstValueFrom } from 'rxjs';
import Swal from 'sweetalert2';
import {
  EmpresaService,
  Empresa,
  CuentaBancaria,
  DocumentoAdjunto,
  EmpresaQr
} from '../../services/empresa.service';
import { DeclectaService } from '../../services/decolecta.service';
import { AlertService } from '../../services/alert.service';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-empresas',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './empresas.component.html',
  styleUrl: './empresas.component.scss'
})
export class EmpresasComponent implements OnInit, OnDestroy {

  empresas: Empresa[] = [];
  cargando = false;
  terminoBusqueda = '';
  procesandoId: number | null = null;

  // Modal crear/editar
  modalAbierto = false;
  modoEdicion = false;
  empresaEditando: Empresa | null = null;
  guardando = false;
  form: Empresa = this.formVacio();
  telefonos: string[] = [''];
  cuentas: CuentaBancaria[] = [this.cuentaVacia()];
  bancos = ['BCP', 'INTERBANK', 'BBVA CONTINENTAL', 'SCOTIABANK', 'BANBIF', 'MIBANCO', 'OTRO'];
  tiposCuenta = [
    { valor: 'SOLES', etiqueta: 'Soles (S/)' },
    { valor: 'DOLARES', etiqueta: 'Dólares (US$)' }
  ];

  // Documentos PDF y QR de la empresa (gestión dentro del modal)
  docsEmpresa = [
    { tipo: 'VIGENCIA_PODERES', etiqueta: 'Vigencia de poderes' },
    { tipo: 'FICHA_RUC', etiqueta: 'Ficha RUC' }
  ];
  qrTipos = [
    { tipo: 'PLIN', etiqueta: 'Plin' },
    { tipo: 'YAPE', etiqueta: 'Yape' }
  ];
  docExistentes: Record<string, DocumentoAdjunto> = {};
  docArchivos: Record<string, File | null> = {};
  docQuitar: Record<string, boolean> = {};
  qrExistentes: Record<string, EmpresaQr> = {};
  qrArchivos: Record<string, File | null> = {};
  qrQuitar: Record<string, boolean> = {};
  qrExistentesImg: Record<string, string> = {};
  qrNuevasImg: Record<string, string> = {};

  // Búsqueda SUNAT
  buscandoRuc = false;

  // Modal compartir datos de pago por WhatsApp
  compartirAbierto = false;
  empresaCompartir: Empresa | null = null;
  cuentaCompartir = -1;
  qrCompartir = '';
  telefonoCompartir = '';
  qrPreviewCompartir: string | null = null;
  compartiendoQr = false;

  constructor(
    private empresaService: EmpresaService,
    private decolectaService: DeclectaService,
    private alert: AlertService
  ) { }

  ngOnInit(): void {
    this.cargarEmpresas();
  }

  ngOnDestroy(): void {
    this.limpiarUrlsAdjuntos();
    this.limpiarPreviewQrCompartir();
  }

  @HostListener('window:app:data-changed')
  onRealtimeChange(): void {
    this.cargarEmpresas();
  }

  cargarEmpresas(): void {
    this.cargando = true;
    this.empresaService.listar().subscribe({
      next: (data) => {
        this.empresas = data;
        this.cargando = false;
      },
      error: () => {
        this.cargando = false;
        this.alert.toastError('Error al cargar las empresas', 'Error');
      }
    });
  }

  get xFiltrados(): Empresa[] {
    if (!this.terminoBusqueda.trim()) return this.empresas;
    const t = this.terminoBusqueda.toLowerCase();
    return this.empresas.filter(e =>
      e.ruc.toLowerCase().includes(t) ||
      e.razonSocial.toLowerCase().includes(t)
    );
  }

  // ── Crear / Editar ────────────────────────────────────────────────────────

  abrirCrear(): void {
    this.modoEdicion = false;
    this.empresaEditando = null;
    this.form = this.formVacio();
    this.telefonos = [''];
    this.cuentas = [this.cuentaVacia()];
    this.limpiarAdjuntos();
    this.modalAbierto = true;
  }

  abrirEditar(empresa: Empresa): void {
    this.modoEdicion = true;
    this.empresaEditando = empresa;
    this.form = { ...empresa };
    this.telefonos = this.parseTelefonos(empresa.telefono);
    this.cuentas = (empresa.cuentas && empresa.cuentas.length)
      ? empresa.cuentas.map(c => ({ ...c }))
      : [this.cuentaVacia()];
    this.limpiarAdjuntos();

    for (const d of empresa.documentos || []) {
      this.docExistentes[d.tipo] = { ...d };
    }
    for (const q of empresa.qrPagos || []) {
      this.qrExistentes[q.tipo] = { ...q };
      if (empresa.id != null) {
        this.cargarQrExistente(empresa.id, q.tipo);
      }
    }
    this.modalAbierto = true;
  }

  private cargarQrExistente(empresaId: number, tipo: string): void {
    this.empresaService.descargarQr(empresaId, tipo).subscribe({
      next: (blob) => {
        if (!blob || blob.size === 0) return;
        if (!this.modalAbierto || this.empresaEditando?.id !== empresaId) return;
        this.qrExistentesImg[tipo] = URL.createObjectURL(blob);
      },
      error: () => { /* sin vista previa */ }
    });
  }

  cerrarModal(): void {
    this.modalAbierto = false;
    this.limpiarAdjuntos();
  }

  private limpiarAdjuntos(): void {
    this.docExistentes = {};
    this.docArchivos = {};
    this.docQuitar = {};
    this.qrExistentes = {};
    this.qrArchivos = {};
    this.qrQuitar = {};
    this.limpiarUrlsAdjuntos();
  }

  private limpiarUrlsAdjuntos(): void {
    Object.values(this.qrExistentesImg).forEach(u => URL.revokeObjectURL(u));
    Object.values(this.qrNuevasImg).forEach(u => URL.revokeObjectURL(u));
    this.qrExistentesImg = {};
    this.qrNuevasImg = {};
  }

  // ── Celulares múltiples ─────────────────────────────────────────────────

  agregarTelefono(): void {
    if (this.telefonos.length >= 9) {
      this.alert.toastInfo('Puedes registrar hasta 9 celulares');
      return;
    }
    this.telefonos.push('');
  }

  quitarTelefono(indice: number): void {
    this.telefonos.splice(indice, 1);
    if (!this.telefonos.length) this.telefonos.push('');
  }

  listaTelefonos(valor?: string): string[] {
    return (valor || '').split(',').map(t => t.trim()).filter(Boolean);
  }

  /** SOLES → "Soles (S/)", DOLARES → "Dólares (US$)". */
  etiquetaTipo(valor?: string): string {
    return this.tiposCuenta.find(t => t.valor === valor)?.etiqueta || valor || '';
  }

  etiquetaQr(tipo?: string): string {
    return this.qrTipos.find(q => q.tipo === tipo)?.etiqueta || tipo || '';
  }

  private parseTelefonos(valor?: string): string[] {
    const lista = this.listaTelefonos(valor);
    return lista.length ? lista : [''];
  }

  // ── Cuentas bancarias ────────────────────────────────────────────────────

  agregarCuenta(): void {
    if (this.cuentas.length >= 5) {
      this.alert.toastInfo('Puedes registrar hasta 5 cuentas');
      return;
    }
    this.cuentas.push(this.cuentaVacia());
  }

  quitarCuenta(indice: number): void {
    this.cuentas.splice(indice, 1);
    if (!this.cuentas.length) this.cuentas.push(this.cuentaVacia());
  }

  private cuentaVacia(): CuentaBancaria {
    return { banco: '', tipoCuenta: '', numeroCuenta: '', cci: '' };
  }

  // ── Documentos PDF de la empresa ─────────────────────────────────────────

  onDocSeleccionado(tipo: string, event: Event): void {
    const input = event.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo) return;

    const ext = archivo.name.split('.').pop()?.toLowerCase() || '';
    if (ext !== 'pdf') {
      this.alert.toastWarning('El documento debe ser un archivo PDF');
      return;
    }
    if (archivo.size > 10 * 1024 * 1024) {
      this.alert.toastWarning('El documento no puede superar 10 MB');
      return;
    }
    this.docArchivos[tipo] = archivo;
    this.docQuitar[tipo] = false;
  }

  quitarDoc(tipo: string): void {
    if (this.docArchivos[tipo]) {
      this.docArchivos[tipo] = null;
      return;
    }
    if (this.docExistentes[tipo]) {
      this.docQuitar[tipo] = true;
    }
  }

  verDocumentoExistente(tipo: string): void {
    const id = this.empresaEditando?.id;
    if (id == null) return;
    this.empresaService.descargarDocumento(id, tipo).subscribe({
      next: (blob) => this.abrirBlob(blob),
      error: () => this.alert.toastWarning('No se pudo abrir el documento')
    });
  }

  verDocumentoEmpresa(empresa: Empresa, tipo: string): void {
    if (empresa.id == null) return;
    this.empresaService.descargarDocumento(empresa.id, tipo).subscribe({
      next: (blob) => this.abrirBlob(blob),
      error: () => this.alert.toastWarning('No se pudo abrir el documento')
    });
  }

  private abrirBlob(blob: Blob): void {
    if (!blob || blob.size === 0) {
      this.alert.toastWarning('El archivo no está disponible');
      return;
    }
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // ── QR de pago (Plin / Yape) ─────────────────────────────────────────────

  onQrSeleccionado(tipo: string, event: Event): void {
    const input = event.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo) return;

    const ext = archivo.name.split('.').pop()?.toLowerCase() || '';
    if (!['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
      this.alert.toastWarning('Formato no válido: use JPG, PNG o WebP');
      return;
    }
    if (archivo.size > 5 * 1024 * 1024) {
      this.alert.toastWarning('La imagen del QR no puede superar 5 MB');
      return;
    }
    if (this.qrNuevasImg[tipo]) {
      URL.revokeObjectURL(this.qrNuevasImg[tipo]);
    }
    this.qrArchivos[tipo] = archivo;
    this.qrQuitar[tipo] = false;
    this.qrNuevasImg[tipo] = URL.createObjectURL(archivo);
  }

  quitarQr(tipo: string): void {
    if (this.qrArchivos[tipo]) {
      if (this.qrNuevasImg[tipo]) {
        URL.revokeObjectURL(this.qrNuevasImg[tipo]);
        delete this.qrNuevasImg[tipo];
      }
      this.qrArchivos[tipo] = null;
      return;
    }
    if (this.qrExistentes[tipo]) {
      this.qrQuitar[tipo] = true;
    }
  }

  qrPreview(tipo: string): string | null {
    return this.qrNuevasImg[tipo]
      || (!this.qrQuitar[tipo] ? this.qrExistentesImg[tipo] : null)
      || null;
  }

  // ── Guardar ───────────────────────────────────────────────────────────────

  async guardar(): Promise<void> {
    if (this.guardando) return;

    if (!/^\d{11}$/.test(this.form.ruc || '')) {
      this.alert.toastWarning('El RUC debe tener exactamente 11 dígitos');
      return;
    }
    if (!this.form.razonSocial || !this.form.razonSocial.trim()) {
      this.alert.toastWarning('La razón social es obligatoria');
      return;
    }

    this.form.telefono = this.telefonos.map(t => t.trim()).filter(Boolean).join(',');

    const cuentasLimpias = this.cuentas
      .map(c => ({
        banco: (c.banco || '').trim(),
        tipoCuenta: (c.tipoCuenta || '').trim(),
        numeroCuenta: (c.numeroCuenta || '').trim(),
        cci: (c.cci || '').trim()
      }))
      .filter(c => c.banco || c.tipoCuenta || c.numeroCuenta || c.cci);

    for (const c of cuentasLimpias) {
      if (!c.banco) {
        this.alert.toastWarning('Cada cuenta debe indicar el banco (o quítala con ×)', 'Falta el banco');
        return;
      }
      if (!c.tipoCuenta) {
        this.alert.toastWarning('Cada cuenta debe indicar si es en soles o dólares', 'Falta el tipo de cuenta');
        return;
      }
      if (!c.numeroCuenta) {
        this.alert.toastWarning('Cada cuenta debe tener número de cuenta (o quítala con ×)', 'Falta el número de cuenta');
        return;
      }
      if (!/^\d{10,25}$/.test(c.numeroCuenta)) {
        this.alert.toastWarning(
          `Debe tener de 10 a 25 dígitos y solo números (tiene ${c.numeroCuenta.length}): ${c.numeroCuenta}`,
          'Revisa el número de cuenta');
        return;
      }
      if (c.cci && !/^\d{20}$/.test(c.cci)) {
        this.alert.toastWarning(
          `El CCI debe tener exactamente 20 dígitos (tiene ${c.cci.length}): ${c.cci}`,
          'Revisa el CCI');
        return;
      }
    }
    this.form.cuentas = cuentasLimpias;

    if (this.modoEdicion) {
      const ok = await this.alert.confirmarEdicion(
        `¿Guardar los cambios de <strong>${this.form.razonSocial}</strong>?`);
      if (!ok) return;
    }

    this.guardando = true;
    const peticion = this.modoEdicion && this.empresaEditando
      ? this.empresaService.editar(this.empresaEditando.id!, this.form)
      : this.empresaService.crear(this.form);

    peticion.subscribe({
      next: (guardada) => this.guardarAdjuntos(guardada?.id ?? this.empresaEditando?.id),
      error: (err) => {
        this.guardando = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo guardar la empresa', 'Error');
      }
    });
  }

  private guardarAdjuntos(id?: number): void {
    if (id == null) {
      this.finalizarGuardado();
      return;
    }
    const ops: Observable<any>[] = [];

    for (const d of this.docsEmpresa) {
      const archivo = this.docArchivos[d.tipo];
      if (archivo) {
        ops.push(this.empresaService.subirDocumento(id, d.tipo, archivo));
      } else if (this.docQuitar[d.tipo] && this.docExistentes[d.tipo]) {
        ops.push(this.empresaService.eliminarDocumento(id, d.tipo));
      }
    }

    for (const q of this.qrTipos) {
      const archivo = this.qrArchivos[q.tipo];
      if (archivo) {
        ops.push(this.empresaService.subirQr(id, q.tipo, archivo));
      } else if (this.qrQuitar[q.tipo] && this.qrExistentes[q.tipo]) {
        ops.push(this.empresaService.eliminarQr(id, q.tipo));
      }
    }

    if (ops.length === 0) {
      this.finalizarGuardado();
      return;
    }

    forkJoin(ops).subscribe({
      next: () => this.finalizarGuardado(),
      error: (err) => {
        this.guardando = false;
        this.cargarEmpresas();
        this.alert.toastError(
          err?.error?.mensaje || 'La empresa se guardó, pero falló la subida de un documento o QR',
          'Error');
      }
    });
  }

  private finalizarGuardado(): void {
    this.guardando = false;
    this.modalAbierto = false;
    this.limpiarAdjuntos();
    this.alert.success(this.modoEdicion ? 'Empresa actualizada' : 'Empresa creada');
    this.cargarEmpresas();
  }

  // ── Búsqueda SUNAT ───────────────────────────────────────────────────────

  buscarSunat(): void {
    if (this.buscandoRuc) return;
    if (!/^\d{11}$/.test(this.form.ruc || '')) {
      this.alert.toastWarning('Ingrese un RUC de 11 dígitos para buscar en SUNAT');
      return;
    }

    this.buscandoRuc = true;
    this.decolectaService.ruc(this.form.ruc).subscribe({
      next: (data) => {
        this.buscandoRuc = false;
        if (data.razon_social) this.form.razonSocial = data.razon_social;
        if (data.direccion) this.form.direccion = data.direccion;
        if (data.distrito) this.form.distrito = data.distrito;
        if (data.provincia) this.form.provincia = data.provincia;
        if (data.departamento) this.form.departamento = data.departamento;
        this.alert.toastSuccess('Datos completados desde SUNAT');
        if (data.estado || data.condicion) {
          this.alert.toastInfo(`SUNAT: ${data.condicion || '—'} - ${data.estado || '—'}`);
        }
      },
      error: () => {
        this.buscandoRuc = false;
        this.alert.toastWarning('No se encontró información para ese RUC');
      }
    });
  }

  // ── Eliminar ──────────────────────────────────────────────────────────────

  eliminar(empresa: Empresa): void {
    Swal.fire({
      title: 'Eliminar empresa',
      html: `¿Eliminar la empresa <strong>${empresa.razonSocial}</strong>?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#ef4444'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.procesandoId = empresa.id ?? null;
      this.empresaService.eliminar(empresa.id!).subscribe({
        next: () => {
          this.procesandoId = null;
          this.alert.success('Empresa eliminada');
          this.cargarEmpresas();
        },
        error: (err) => {
          this.procesandoId = null;
          this.alert.toastError(err?.error?.mensaje || 'No se pudo eliminar la empresa', 'Error');
        }
      });
    });
  }

  // ── Compartir datos de pago (cuenta + CCI + QR) por WhatsApp ─────────────

  abrirCompartir(empresa: Empresa): void {
    this.limpiarPreviewQrCompartir();
    this.empresaCompartir = empresa;
    this.cuentaCompartir = (empresa.cuentas && empresa.cuentas.length) ? 0 : -1;
    this.qrCompartir = (empresa.qrPagos && empresa.qrPagos.length) ? empresa.qrPagos[0].tipo : '';
    this.telefonoCompartir = '';
    this.compartirAbierto = true;
    this.cargarPreviewQrCompartir();
  }

  cerrarCompartir(): void {
    this.compartirAbierto = false;
    this.empresaCompartir = null;
    this.limpiarPreviewQrCompartir();
  }

  private limpiarPreviewQrCompartir(): void {
    if (this.qrPreviewCompartir) {
      URL.revokeObjectURL(this.qrPreviewCompartir);
      this.qrPreviewCompartir = null;
    }
  }

  get cuentasEmpresaCompartir(): CuentaBancaria[] {
    return this.empresaCompartir?.cuentas || [];
  }

  get qrsEmpresaCompartir(): EmpresaQr[] {
    return this.empresaCompartir?.qrPagos || [];
  }

  qrCompartirSeleccionado(): EmpresaQr | null {
    return this.qrsEmpresaCompartir.find(q => q.tipo === this.qrCompartir) || null;
  }

  cargarPreviewQrCompartir(): void {
    this.limpiarPreviewQrCompartir();
    const empresa = this.empresaCompartir;
    const qr = this.qrCompartirSeleccionado();
    if (!empresa?.id || !qr) return;
    this.empresaService.descargarQr(empresa.id, qr.tipo).subscribe({
      next: (blob) => {
        if (!blob || blob.size === 0 || !this.compartirAbierto) return;
        if (this.empresaCompartir?.id !== empresa.id || this.qrCompartir !== qr.tipo) return;
        this.qrPreviewCompartir = URL.createObjectURL(blob);
      },
      error: () => { /* sin vista previa */ }
    });
  }

  urlQrPublico(token?: string): string {
    return token ? `${environment.apiUrl}/api/public/qr/${token}` : '';
  }

  get mensajeCompartirPreview(): string {
    return this.mensajeCompartir();
  }

  private mensajeCompartir(): string {
    const e = this.empresaCompartir;
    if (!e) return '';
    const lineas: string[] = [`*DATOS DE PAGO - ${e.razonSocial}*`];
    if (e.ruc) lineas.push(`RUC: ${e.ruc}`);

    const cuenta = this.cuentaCompartir >= 0
      ? this.cuentasEmpresaCompartir[this.cuentaCompartir]
      : undefined;
    if (cuenta) {
      lineas.push('');
      lineas.push(`*Banco:* ${cuenta.banco}`);
      if (cuenta.tipoCuenta) lineas.push(`*Tipo de cuenta:* ${this.etiquetaTipo(cuenta.tipoCuenta)}`);
      lineas.push(`*N.º de cuenta:* ${cuenta.numeroCuenta}`);
      if (cuenta.cci) lineas.push(`*CCI:* ${cuenta.cci}`);
    }

    const qr = this.qrCompartirSeleccionado();
    const urlQr = this.urlQrPublico(qr?.publicToken);
    if (qr && urlQr) {
      lineas.push('');
      lineas.push(`*QR ${this.etiquetaQr(qr.tipo)}:* ${urlQr}`);
    }
    return lineas.join('\n');
  }

  /** Abre WhatsApp sin número para elegir un chat existente de tus contactos. */
  elegirChatWhatsApp(): void {
    if (!this.empresaCompartir) return;
    const mensaje = encodeURIComponent(this.mensajeCompartir());
    window.open(`https://wa.me/?text=${mensaje}`, '_blank', 'noopener,noreferrer');
    this.cerrarCompartir();
  }

  /** Abre WhatsApp con el número escrito (9 dígitos → prefijo 51). */
  enviarANumero(): void {
    if (!this.empresaCompartir) return;
    const numero = this.normalizarTelefono(this.telefonoCompartir);
    if (!numero || numero.length < 8) {
      this.alert.toastWarning('Ingresa un número de WhatsApp válido');
      return;
    }
    const mensaje = encodeURIComponent(this.mensajeCompartir());
    window.open(`https://wa.me/${numero}?text=${mensaje}`, '_blank', 'noopener,noreferrer');
    this.cerrarCompartir();
  }

  normalizarTelefono(telefono?: string): string {
    let digitos = (telefono || '').replace(/\D/g, '');
    if (!digitos) return '';
    if (digitos.length === 9) digitos = '51' + digitos;
    return digitos;
  }

  get contactPickerDisponible(): boolean {
    return typeof (navigator as any).contacts?.select === 'function';
  }

  elegirContacto(): void {
    const contacts = (navigator as any).contacts;
    if (!contacts?.select) {
      this.alert.toastWarning('Este navegador no permite elegir contactos');
      return;
    }
    contacts.select(['tel'], { multiple: false })
      .then((resultado: Array<{ tel?: string[] }>) => {
        const telefono = resultado?.[0]?.tel?.[0];
        if (telefono) this.telefonoCompartir = telefono;
      })
      .catch(() => { /* el usuario canceló */ });
  }

  async copiarMensajeCompartir(): Promise<void> {
    const mensaje = this.mensajeCompartir();
    if (!mensaje) return;
    try {
      await navigator.clipboard.writeText(mensaje);
      this.alert.toastSuccess('Mensaje copiado');
    } catch {
      this.alert.toastWarning('No se pudo copiar el mensaje');
    }
  }

  /** Comparte la imagen del QR (y el texto) con la hoja nativa del dispositivo. */
  async compartirQrImagen(): Promise<void> {
    const e = this.empresaCompartir;
    const qr = this.qrCompartirSeleccionado();
    if (!e?.id || !qr) {
      this.alert.toastWarning('Selecciona un QR para compartir');
      return;
    }
    if (typeof navigator.share !== 'function') {
      this.alert.toastInfo(
        'Este navegador no permite compartir imágenes. Usa "Elegir chat" o copia el mensaje (incluye el enlace del QR).');
      return;
    }
    this.compartiendoQr = true;
    try {
      const blob = await firstValueFrom(this.empresaService.descargarQr(e.id, qr.tipo));
      const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
      const file = new File(
        [blob],
        `QR-${qr.tipo.toLowerCase()}-${e.ruc}.${ext}`,
        { type: blob.type || 'image/jpeg' }
      );
      const datos: any = {
        title: `QR ${this.etiquetaQr(qr.tipo)} - ${e.razonSocial}`,
        text: this.mensajeCompartir(),
        files: [file]
      };
      const puedeCompartir = (navigator as any).canShare;
      if (puedeCompartir && !puedeCompartir.call(navigator, { files: [file] })) {
        this.alert.toastWarning('Tu dispositivo no permite compartir la imagen del QR; el mensaje incluye su enlace');
        return;
      }
      await navigator.share(datos);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        this.alert.toastError('No se pudo compartir el QR');
      }
    } finally {
      this.compartiendoQr = false;
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private formVacio(): Empresa {
    return {
      ruc: '',
      razonSocial: '',
      nombreComercial: '',
      direccion: '',
      distrito: '',
      provincia: '',
      departamento: '',
      telefono: '',
      correo: ''
    };
  }
}
