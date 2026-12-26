import { Component, OnInit, ViewChild, ElementRef, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import Swal from 'sweetalert2';
import { firstValueFrom } from 'rxjs';
import {
  VentaService,
  VentaCrear,
  VentaListado,
  VentaDetalle,
  VentaVendedores,
  ComisionRepartoSocio
} from '../../services/venta.service';
import { LoteService, Lote } from '../../services/lote.service';
import { ClienteService, Cliente } from '../../services/cliente.service';
import { DeclectaService } from '../../services/decolecta.service';
import { EmpresaService, Empresa } from '../../services/empresa.service';
import { ProyectoService, Proyecto } from '../../services/proyecto.service';

import { ParametroComisionService, ParametroComision } from '../../services/parametro-comision.service';
import { PagoComision } from '../../services/comision.service';
import { AlertService } from '../../services/alert.service';
import { Asociado, AsociadoService } from '../../services/asociado.service';
import { TokenService } from '../../auth/token.service';
import { Separacion, SeparacionService } from '../../services/separacion.service';
import { CurrencyFormatterDirective } from '../../directives/currency-formatter';
import { PlanoLotesComponent, LoteEstado } from '../../components/plano-lotes/plano-lotes.component';
import { maxCuotasProyecto, normalizarProyecto, PlanoConfig, planoParaProyecto } from '../../config/planos.config';

interface VentaForm {
  idEmpresa: number | null;
  idProyecto: number | null;
  idVendedorAsociado: number | null;
  participaJefe: boolean;
  fechaVenta: string;
  precioVenta: number | null;
  modalidad: string;
  montoInicial: number | null;
  numCuotas: number | null;
  comisionManual: number | null;
  /** En porcentaje (30 = 30%). Null = usar el parámetro vigente. */
  porcentajeAnticipo: number | null;
  /** Monto de cada letra. Null = usar el parámetro vigente. */
  montoCuota: number | null;
  notas: string;
}

interface RepartoForm {
  idSocio: number | null;
  participaInicial: boolean;
  inicialModo: 'PCT' | 'MONTO';
  /** En porcentaje (50 = 50%). */
  porcentajeInicial: number | null;
  montoInicial: number | null;
  participaCuotas: boolean;
  cuotasModo: 'PCT' | 'MONTO';
  /** En porcentaje (50 = 50%). */
  porcentajeCuotas: number | null;
  montoCuotaSocio: number | null;
}

@Component({
  selector: 'app-ventas',
  standalone: true,
  imports: [CommonModule, FormsModule, CurrencyFormatterDirective, PlanoLotesComponent],
  templateUrl: './ventas.component.html',
  styleUrl: './ventas.component.scss'
})
export class VentasComponent implements OnInit {

  ventas: VentaListado[] = [];
  cargando = false;
  filtroPrograma: '' | number = '';
  filtroVendedor: '' | 'YO' | number = '';
  filtroMz = '';
  filtroLt = '';
  lotesPlano: Lote[] = [];

  // Catálogos del modal de nueva venta
  empresas: Empresa[] = [];
  proyectos: Proyecto[] = [];
  lotes: Lote[] = [];               // lotes del programa seleccionado (sin VENDIDOS)
  clientes: Cliente[] = [];
  socios: Asociado[] = [];
  lotesSeleccionados: Lote[] = [];
  clientesSeleccionados: Cliente[] = [];
  repartos: RepartoForm[] = [];
  parametro: ParametroComision | null = null;
  asociados: Asociado[] = [];
  esAsociado = false;

  cargandoCatalogos = false;
  modalAbierto = false;
  guardando = false;
  separacionOrigen: Separacion | null = null;
  form: VentaForm = this.formVacio();

  // Selects con búsqueda (mismo patrón que la vista "registrar contrato")
  @ViewChild('empresaBusquedaContainer') empresaBusquedaContainer?: ElementRef;
  @ViewChild('proyectoBusquedaContainer') proyectoBusquedaContainer?: ElementRef;
  @ViewChild('loteBusquedaContainer') loteBusquedaContainer?: ElementRef;
  @ViewChild('clienteBusquedaContainer') clienteBusquedaContainer?: ElementRef;
  @ViewChild('empresaInput') empresaInput?: ElementRef<HTMLInputElement>;
  @ViewChild('proyectoInput') proyectoInput?: ElementRef<HTMLInputElement>;

  filtroEmpresa = '';
  mostrarEmpresas = false;
  empresasFiltradas: Empresa[] = [];

  filtroProyecto = '';
  mostrarProyectos = false;
  proyectosFiltrados: Proyecto[] = [];

  filtroLote = '';
  mostrarLotes = false;
  lotesFiltrados: Lote[] = [];

  filtroCliente = '';
  mostrarClientes = false;
  clientesFiltrados: Cliente[] = [];

  clienteModalAbierto = false;
  guardandoCliente = false;
  buscandoDniCliente = false;
  nuevoCliente: Cliente = {
    tipoDocumento: 'DNI',
    numDocumento: '',
    nombres: '',
    apellidos: '',
    telefono: '',
    correo: '',
    direccion: '',
    prospecto: false,
    creadoEnSeparacion: false,
    idVendedorAsociado: null
  };

  // Detalle
  detalleAbierto = false;
  cargandoDetalle = false;
  detalle: VentaDetalle | null = null;

  // Editar vendedores de una venta existente
  vendedoresAbierto = false;
  cargandoVendedores = false;
  guardandoVendedores = false;
  editVentaId: number | null = null;
  editVentaEtiqueta = '';
  editModalidad = 'FINANCIADO';
  editPrecioVenta: number | null = null;
  editMontoInicial: number | null = null;
  editParticipaJefe = true;
  editIdVendedorAsociado: number | null = null;
  editRepartos: Array<{
    idSocio: number | null;
    porcentajeInicial: number | null;
    porcentajeCuotas: number | null;
  }> = [];

  constructor(
    private ventaService: VentaService,
    private loteService: LoteService,
    private clienteService: ClienteService,
    private decolectaService: DeclectaService,
    private empresaService: EmpresaService,
    private proyectoService: ProyectoService,
    private parametroService: ParametroComisionService,
    private asociadoService: AsociadoService,
    private tokenService: TokenService,
    private alert: AlertService,
    private route: ActivatedRoute,
    private router: Router,
    private separacionService: SeparacionService
  ) { }

  @HostListener('document:click', ['$event'])
  onClick(event: MouseEvent): void {
    const t = event.target as HTMLElement;
    if (this.empresaBusquedaContainer && !this.empresaBusquedaContainer.nativeElement.contains(t)) {
      this.mostrarEmpresas = false;
    }
    if (this.proyectoBusquedaContainer && !this.proyectoBusquedaContainer.nativeElement.contains(t)) {
      this.mostrarProyectos = false;
    }
    if (this.loteBusquedaContainer && !this.loteBusquedaContainer.nativeElement.contains(t)) {
      this.mostrarLotes = false;
    }
    if (this.clienteBusquedaContainer && !this.clienteBusquedaContainer.nativeElement.contains(t)) {
      this.mostrarClientes = false;
    }
  }

  ngOnInit(): void {
    this.esAsociado = this.tokenService.esAsociado();
    this.cargar();
    this.cargarDatosPlano();
    if (!this.esAsociado) {
      this.cargarAsociados();
    }
    const separacionId = Number(this.route.snapshot.queryParamMap.get('separacionId'));
    if (Number.isFinite(separacionId) && separacionId > 0) {
      void this.abrirCrear(separacionId);
    }
  }

  /** Proyectos y lotes para mostrar el plano debajo de los filtros. */
  private cargarDatosPlano(): void {
    this.proyectoService.listar().subscribe({ next: (d) => (this.proyectos = d), error: () => undefined });
    this.loteService.listar().subscribe({ next: (d) => (this.lotesPlano = d), error: () => undefined });
  }

  private cargarAsociados(): void {
    this.asociadoService.listar().subscribe({
      next: (data) => this.asociados = data.filter(a => a.estado === 'activo'),
      error: () => this.asociados = []
    });
  }

  @HostListener('window:app:data-changed')
  onRealtimeChange(): void {
    this.cargar();
    this.cargarDatosPlano();
    if (!this.esAsociado) {
      this.cargarAsociados();
    }
  }

  cargar(): void {
    this.cargando = true;
    this.ventaService.listar().subscribe({
      next: (data) => {
        this.ventas = data;
        this.cargando = false;
      },
      error: () => {
        this.cargando = false;
        this.alert.toastError('Error al cargar las ventas', 'Error');
      }
    });
  }

  // ── Filtros + plano ───────────────────────────────────────────────────────

  get proyectosFiltro(): Proyecto[] {
    return [...this.proyectos].sort((a, b) =>
      (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' }));
  }

  get proyectoFiltro(): Proyecto | undefined {
    if (this.filtroPrograma === '' || this.filtroPrograma == null) return undefined;
    return this.proyectos.find(p => p.id === this.filtroPrograma);
  }

  get maxCuotasVenta(): number {
    const proyecto = this.proyectos.find(p => p.id === this.form.idProyecto);
    return maxCuotasProyecto(proyecto?.nombre ?? '');
  }

  get planActual(): PlanoConfig | null {
    const p = this.proyectoFiltro;
    return p ? planoParaProyecto(p.nombre) : null;
  }

  get lotesParaPlano(): LoteEstado[] {
    const plan = this.planActual;
    return this.lotesPlano.flatMap(l => {
      const planLote = planoParaProyecto(l.proyecto);
      if (plan?.incluirTodos) {
        if (planLote?.proyecto) return [];
      } else {
        if (plan?.proyecto && planLote !== plan) return [];
        if (!plan?.proyecto && planLote?.proyecto) return [];
      }
      const programa = this.programaDeProyecto(l.idProyecto);
      return programa ? [{ ...l, programa, programaNombre: l.proyecto }] : [];
    });
  }

  private programaDeProyecto(idProyecto?: number): string | null {
    if (idProyecto == null) return null;
    const proyecto = this.proyectos.find(p => p.id === idProyecto);
    if (!proyecto) return null;
    return planoParaProyecto(proyecto.nombre)?.programa ?? null;
  }

  get ventasFiltradas(): VentaListado[] {
    let lista = this.ventas;

    if (this.filtroVendedor === 'YO') {
      lista = lista.filter(v => v.idVendedorAsociado == null);
    } else if (typeof this.filtroVendedor === 'number') {
      lista = lista.filter(v =>
        v.idVendedorAsociado === this.filtroVendedor
        || (v.idsVendedoresAsociados || []).includes(this.filtroVendedor as number));
    }

    const proyecto = this.proyectoFiltro;
    if (proyecto) {
      const objetivo = normalizarProyecto(proyecto.nombre);
      lista = lista.filter(v => normalizarProyecto(v.programas || '').includes(objetivo));
    }

    const mz = this.filtroMz.trim().toUpperCase();
    if (mz) {
      lista = lista.filter(v => (v.loteEtiqueta || '').toUpperCase().includes(`MZ.${mz}`));
    }

    const lt = this.filtroLt.trim().toUpperCase();
    if (lt) {
      lista = lista.filter(v => (v.loteEtiqueta || '').toUpperCase().includes(`LT.${lt}`));
    }

    return lista;
  }

  // ── Nueva venta ───────────────────────────────────────────────────────────

  async abrirCrear(separacionId?: number): Promise<void> {
    this.form = this.formVacio();
    this.separacionOrigen = null;
    this.clienteModalAbierto = false;
    this.lotesSeleccionados = [];
    this.clientesSeleccionados = [];
    this.repartos = [];
    this.parametro = null;
    this.lotes = [];
    this.lotesFiltrados = [];
    this.filtroEmpresa = '';
    this.filtroProyecto = '';
    this.filtroLote = '';
    this.filtroCliente = '';
    this.mostrarEmpresas = false;
    this.mostrarProyectos = false;
    this.mostrarLotes = false;
    this.mostrarClientes = false;
    this.modalAbierto = true;
    this.cargandoCatalogos = true;

    try {
      const [empresas, proyectos, clientes, vendedores] = await Promise.all([
        firstValueFrom(this.empresaService.listar()),
        firstValueFrom(this.proyectoService.listar()),
        firstValueFrom(this.clienteService.listar()),
        this.esAsociado
          ? Promise.resolve([] as Asociado[])
          : firstValueFrom(this.asociadoService.listar())
      ]);
      this.empresas = empresas;
      this.proyectos = proyectos;
      this.clientes = clientes;
      this.socios = vendedores.filter(a => a.estado === 'activo');
      // Las listas se calculan al enfocar cada campo (focus),
      // así el modal NO se abre con los desplegables ya visibles.
      if (separacionId && separacionId > 0) {
        await this.precargarSeparacion(separacionId);
      }
    } catch (err: any) {
      this.modalAbierto = false;
      this.alert.toastError(err?.error?.mensaje || 'No se pudieron cargar empresas, programas y clientes', 'Error');
    } finally {
      this.cargandoCatalogos = false;
    }
  }

  cerrarModal(): void {
    this.modalAbierto = false;
    this.clienteModalAbierto = false;
    this.separacionOrigen = null;
    if (this.route.snapshot.queryParamMap.has('separacionId')) {
      this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  /** Precarga el formulario de venta con los datos de una separación vigente. */
  private async precargarSeparacion(id: number): Promise<void> {
    try {
      const sep = await firstValueFrom(this.separacionService.obtener(id));
      if (sep.ajena) {
        this.alert.toastWarning('La separación externa no se puede convertir en venta');
        return;
      }
      const estado = String(sep.estado || '').toUpperCase();
      if (estado !== 'RESERVADA' && estado !== 'EN_PROCESO') {
        this.alert.toastWarning('La separación ya no está vigente');
        return;
      }
      const idsLotes = (sep.lotes || []).map(l => l.idLote);
      if (!idsLotes.length) {
        this.alert.toastWarning('La separación no tiene lotes');
        return;
      }

      const todosLotes = await firstValueFrom(this.loteService.listar());
      const seleccionados = idsLotes
        .map(idLote => todosLotes.find(l => l.id === idLote))
        .filter((l): l is Lote => !!l);
      if (seleccionados.length !== idsLotes.length) {
        this.alert.toastWarning('No se encontraron todos los lotes de la separación');
        return;
      }

      const primerLote = seleccionados[0];
      const empresa = this.empresas.find(e => e.id === primerLote.idEmpresa);
      if (empresa?.id != null) {
        this.form.idEmpresa = empresa.id;
        this.filtroEmpresa = empresa.nombreComercial?.trim() || empresa.razonSocial;
        this.cargarParametro(empresa.id);
      }
      const proyecto = this.proyectos.find(p => p.id === primerLote.idProyecto);
      if (proyecto?.id != null) {
        this.form.idProyecto = proyecto.id;
        this.filtroProyecto = proyecto.nombre;
      }
      this.lotes = todosLotes.filter(l =>
        l.idProyecto === primerLote.idProyecto && l.estado !== 'VENDIDO' && !l.ventaActiva);
      this.lotesFiltrados = [];
      this.lotesSeleccionados = seleccionados;

      let cliente: Cliente | undefined;
      if (sep.idCliente != null) {
        cliente = this.clientes.find(c => c.id === sep.idCliente);
        if (!cliente) {
          try {
            cliente = await firstValueFrom(this.clienteService.obtener(sep.idCliente));
          } catch {
            cliente = undefined;
          }
        }
      } else if (sep.clienteDocumento) {
        const doc = sep.clienteDocumento.trim();
        cliente = this.clientes.find(c => (c.numDocumento || '').trim() === doc);
        if (!cliente) {
          try {
            cliente = await firstValueFrom(this.clienteService.buscarPorDocumento(doc));
          } catch {
            cliente = undefined;
          }
        }
      }
      if (cliente?.id != null) {
        if (!this.clientes.some(c => c.id === cliente!.id)) {
          this.clientes = [...this.clientes, cliente];
        }
        this.clientesSeleccionados = [cliente];
      } else {
        this.alert.toastWarning('La separación no tiene un cliente vinculado; agréguelo para continuar');
      }

      const totalPrecio = (sep.lotes || []).reduce((sum, l) => sum + (Number(l.precio) || 0), 0);
      const totalInicial = (sep.lotes || []).reduce((sum, l) => sum + (Number(l.inicial) || 0), 0);
      this.form.precioVenta = totalPrecio > 0 ? totalPrecio : null;
      this.form.montoInicial = totalInicial > 0 ? totalInicial : null;
      this.form.numCuotas = sep.lotes?.[0]?.numCuotas ?? null;
      this.form.modalidad = totalPrecio > 0 && totalInicial >= totalPrecio ? 'CONTADO' : 'FINANCIADO';
      this.form.notas = sep.nota || '';
      if (!this.esAsociado && sep.idVendedorAsociado != null
          && sep.idVendedorAsociado !== this.tokenService.getIdUsuario()) {
        this.form.idVendedorAsociado = sep.idVendedorAsociado;
      }

      this.separacionOrigen = sep;
      this.recalcularRepartos();
      this.alert.toastInfo(
        `Separación ${sep.numero} precargada. Revise los datos y confirme la venta.`,
        'Convertir separación');
    } catch (err: any) {
      this.alert.toastError(err?.error?.mensaje || 'No se pudo cargar la separación', 'Error');
    }
  }

  // ── Empresa (paso 1 de la cascada) ────────────────────────────────────────

  filtrarEmpresas(): void {
    const f = this.filtroEmpresa.trim().toLowerCase();
    this.empresasFiltradas = this.empresas.filter(e =>
      (e.razonSocial || '').toLowerCase().includes(f) ||
      (e.nombreComercial || '').toLowerCase().includes(f) ||
      (e.ruc || '').includes(f));
    this.mostrarEmpresas = true;
  }

  /**
   * Al enfocar el campo se despliega la lista COMPLETA (aunque el input
   * conserve el nombre ya elegido) y se selecciona el texto para que
   * la primera tecla lo reemplace.
   */
  abrirEmpresas(): void {
    this.empresasFiltradas = this.empresas;
    this.mostrarEmpresas = true;
    this.empresaInput?.nativeElement.select();
  }

  seleccionarEmpresa(e: Empresa): void {
    const mismo = this.form.idEmpresa === e.id;
    this.form.idEmpresa = e.id ?? null;
    this.filtroEmpresa = e.nombreComercial?.trim() || e.razonSocial;
    this.mostrarEmpresas = false;
    if (!mismo) {
      // Al cambiar de empresa se limpia el programa y los lotes elegidos
      this.form.idProyecto = null;
      this.filtroProyecto = '';
      this.lotes = [];
      this.lotesFiltrados = [];
      this.lotesSeleccionados = [];
      this.actualizarTotalDesdeLotes();
      this.cargarParametro(this.form.idEmpresa);
    }
    this.filtrarProyectos();
  }

  // ── Programa / proyecto (paso 2) ──────────────────────────────────────────

  get proyectosDeEmpresa(): Proyecto[] {
    return this.proyectos.filter(p => p.idEmpresa === this.form.idEmpresa);
  }

  filtrarProyectos(): void {
    if (!this.form.idEmpresa) {
      this.proyectosFiltrados = [];
      this.mostrarProyectos = true;
      return;
    }
    const f = this.filtroProyecto.trim().toLowerCase();
    this.proyectosFiltrados = this.proyectosDeEmpresa.filter(p =>
      (p.nombre || '').toLowerCase().includes(f));
    this.mostrarProyectos = true;
  }

  /** Igual que abrirEmpresas: lista completa al desplegar + texto a reemplazar. */
  abrirProyectos(): void {
    this.proyectosFiltrados = this.proyectosDeEmpresa;
    this.mostrarProyectos = true;
    this.proyectoInput?.nativeElement.select();
  }

  seleccionarProyecto(p: Proyecto): void {
    const mismo = this.form.idProyecto === p.id;
    this.form.idProyecto = p.id ?? null;
    this.filtroProyecto = p.nombre;
    this.mostrarProyectos = false;
    if (mismo) return;
    this.lotesSeleccionados = [];
    this.actualizarTotalDesdeLotes();
    this.cargarLotesDelProyecto();
  }

  private cargarLotesDelProyecto(): void {
    if (!this.form.idProyecto) {
      this.lotes = [];
      this.lotesFiltrados = [];
      return;
    }
    this.loteService.listar({ idProyecto: this.form.idProyecto }).subscribe({
      next: (lotes) => {
        // Fuera los vendidos y los que ya tienen venta activa (solo la anulación los libera)
        this.lotes = lotes.filter(l => l.estado !== 'VENDIDO' && !l.ventaActiva);
        this.filtrarLotes();
      },
      error: () => this.alert.toastError('No se pudieron cargar los lotes del programa', 'Error')
    });
  }

  // ── Lotes (multi-selección con suma) ──────────────────────────────────────

  filtrarLotes(): void {
    const f = this.filtroLote.trim().toLowerCase();
    this.lotesFiltrados = this.lotes.filter(l =>
      !this.lotesSeleccionados.some(s => s.id === l.id) &&
      this.loteCoincide(l, f));
    this.mostrarLotes = true;
  }

  seleccionarLote(l: Lote): void {
    if (l.id == null || this.lotesSeleccionados.some(s => s.id === l.id)) return;
    this.lotesSeleccionados.push(l);
    this.filtroLote = '';
    this.filtrarLotes();
    this.actualizarTotalDesdeLotes();
    setTimeout(() => { this.mostrarLotes = false; }, 0);
  }

  eliminarLote(id?: number): void {
    if (id == null) return;
    this.lotesSeleccionados = this.lotesSeleccionados.filter(l => l.id !== id);
    this.filtrarLotes();
    this.actualizarTotalDesdeLotes();
  }

  /** Suma de precios de lista → total (editable por si hay descuento). */
  private actualizarTotalDesdeLotes(): void {
    this.form.precioVenta = this.lotesSeleccionados.length > 0 ? this.totalLista : null;
    this.form.montoInicial = this.lotesSeleccionados.reduce((a, l) => a + (Number(l.inicial) || 0), 0) || null;
    this.form.numCuotas = this.lotesSeleccionados[0]?.numCuotas ?? null;
  }

  /** Suma de los precios de lista de los lotes seleccionados. */
  get totalLista(): number {
    return this.lotesSeleccionados.reduce((a, l) => a + (Number(l.precio) || 0), 0);
  }

  private loteCoincide(l: Lote, texto: string): boolean {
    if (!texto) return true;

    const sinAcentos = (v: string) => (v || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const soloAlfanum = (v: string) => sinAcentos(v).replace(/[^a-z0-9]/g, '');
    // Quita palabras como "mz", "lt", "manzana", "lote" y separadores:
    // "B 15", "B15", "B-15", "Mz.B Lt.15" => "b15"
    const limpiarConsulta = (v: string) => sinAcentos(v)
      .replace(/manzana|mza|mz|lotes|lote|lt/g, '')
      .replace(/[^a-z0-9]/g, '');

    const q = limpiarConsulta(texto);
    if (!q) return true;

    const mz = soloAlfanum(l.manzana || '');
    const num = soloAlfanum(String(l.numero ?? ''));
    const combinado = `${mz}${num}`;

    if (combinado.includes(q) || `${num}${mz}`.includes(q)) return true;
    if (mz.includes(q) || num.includes(q)) return true;

    const desc = sinAcentos(l.descripcion || '');
    const proy = sinAcentos(l.proyecto || '');
    return desc.includes(sinAcentos(texto)) || proy.includes(sinAcentos(texto));
  }

  // ── Clientes (multi-selección) ────────────────────────────────────────────

  filtrarClientes(): void {
    const f = this.filtroCliente.trim().toLowerCase();
    this.clientesFiltrados = this.clientes.filter(c =>
      !this.clientesSeleccionados.some(s => s.id === c.id) &&
      ((c.nombres || '').toLowerCase().includes(f) ||
        (c.apellidos || '').toLowerCase().includes(f) ||
        (c.numDocumento || '').includes(f)));
    this.mostrarClientes = true;
  }

  seleccionarCliente(c: Cliente): void {
    if (c.id == null || this.clientesSeleccionados.some(s => s.id === c.id)) return;
    this.clientesSeleccionados.push(c);
    this.filtroCliente = '';
    this.filtrarClientes();
    setTimeout(() => { this.mostrarClientes = false; }, 0);
  }

  eliminarCliente(id?: number): void {
    if (id == null) return;
    this.clientesSeleccionados = this.clientesSeleccionados.filter(c => c.id !== id);
    this.filtrarClientes();
  }

  etiquetaLote(l: Lote): string {
    const area = l.areaM2 != null ? ` · ${l.areaM2} m²` : '';
    return `Mz.${l.manzana} Lt.${l.numero}${area}`;
  }

  etiquetaCliente(c: Cliente): string {
    return `${c.nombres || ''} ${c.apellidos || ''}`.trim();
  }

  // ── Registrar cliente desde el modal de venta ─────────────────────────────

  abrirNuevoCliente(): void {
    this.mostrarClientes = false;
    this.nuevoCliente = this.clienteVacio();
    this.clienteModalAbierto = true;
  }

  cerrarNuevoCliente(): void {
    if (this.guardandoCliente) return;
    this.clienteModalAbierto = false;
  }

  private clienteVacio(): Cliente {
    return {
      tipoDocumento: 'DNI',
      numDocumento: '',
      nombres: '',
      apellidos: '',
      telefono: '',
      correo: '',
      direccion: '',
      prospecto: false,
      creadoEnSeparacion: false,
      idVendedorAsociado: this.idAsociadoParaClienteVenta()
    };
  }

  private idAsociadoParaClienteVenta(): number | null {
    if (this.esAsociado) return null;
    if (!this.form.participaJefe) {
      return this.repartos.find(r => r.idSocio != null)?.idSocio ?? null;
    }
    return this.form.idVendedorAsociado ?? null;
  }

  buscarDniCliente(): void {
    if (this.buscandoDniCliente) return;
    const dni = (this.nuevoCliente.numDocumento || '').trim();
    if (!/^\d{8}$/.test(dni)) {
      this.alert.toastWarning('El DNI debe tener 8 dígitos');
      return;
    }
    this.buscandoDniCliente = true;
    this.decolectaService.dni(dni).subscribe({
      next: (data) => {
        this.buscandoDniCliente = false;
        if (data.first_name) this.nuevoCliente.nombres = data.first_name;
        const apellidos = [data.first_last_name, data.second_last_name]
          .filter(Boolean).join(' ');
        if (apellidos) this.nuevoCliente.apellidos = apellidos;
        this.alert.toastSuccess('Datos completados desde RENIEC');
      },
      error: () => {
        this.buscandoDniCliente = false;
        this.alert.toastWarning('No se encontró información para ese DNI');
      }
    });
  }

  guardarNuevoCliente(): void {
    if (this.guardandoCliente) return;
    if (!this.nuevoCliente.nombres?.trim()) {
      this.alert.toastWarning('Los nombres / razón social son obligatorios');
      return;
    }
    const payload: Cliente = {
      ...this.nuevoCliente,
      nombres: this.nuevoCliente.nombres.trim(),
      apellidos: this.nuevoCliente.apellidos?.trim() || undefined,
      numDocumento: this.nuevoCliente.numDocumento?.trim() || '',
      telefono: this.nuevoCliente.telefono?.trim() || undefined,
      creadoEnSeparacion: false,
      idVendedorAsociado: this.idAsociadoParaClienteVenta()
    };
    this.guardandoCliente = true;
    this.clienteService.crear(payload).subscribe({
      next: (creado) => {
        this.guardandoCliente = false;
        const idx = this.clientes.findIndex(c => c.id === creado.id);
        if (idx >= 0) {
          this.clientes[idx] = creado;
        } else {
          this.clientes = [...this.clientes, creado];
        }
        this.clienteModalAbierto = false;
        this.seleccionarCliente(creado);
        this.alert.toastSuccess('Cliente registrado y seleccionado');
      },
      error: (err) => {
        this.guardandoCliente = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo registrar el cliente', 'Error');
      }
    });
  }

  // ── Parámetro vigente + reparto con socios ──────────────────────────────────

  private cargarParametro(idEmpresa: number | null): void {
    this.parametro = null;
    if (idEmpresa == null) return;
    this.parametroService.vigente(idEmpresa).subscribe({
      next: (p) => {
        this.parametro = p;
        this.recalcularRepartos();
      },
      error: () => {
        this.parametro = null;
      }
    });
  }

  get porcentajeComisionCalc(): number {
    const p = this.parametro;
    if (!p) return 0.03;
    return this.form.modalidad === 'CONTADO'
      ? (p.porcentajeComisionContado ?? 0.03)
      : (p.porcentajeComision ?? 0.03);
  }

  get comisionTotalCalc(): number {
    if (this.form.comisionManual != null) return this.form.comisionManual;
    return Math.round((this.form.precioVenta || 0) * this.porcentajeComisionCalc * 100) / 100;
  }

  /** % (fracción 0..1) del inicial del cliente que se paga como anticipo. */
  get porcentajeAnticipoCalc(): number {
    if (this.form.porcentajeAnticipo != null) return this.form.porcentajeAnticipo / 100;
    const p = this.parametro;
    if (p?.anticipoMontoFijo != null) return 0;
    return p?.anticipoPorcentaje ?? 0.30;
  }

  get inicialTotalCalc(): number {
    const total = this.comisionTotalCalc;
    if (this.form.modalidad === 'CONTADO') return total;
    if (this.parametro?.anticipoMontoFijo != null) {
      return Math.min(this.parametro.anticipoMontoFijo, total);
    }
    const montoInicial = this.form.montoInicial || 0;
    const ant = Math.round(montoInicial * this.porcentajeAnticipoCalc * 100) / 100;
    return Math.min(Math.max(0, ant), total);
  }

  get cuotaBaseCalc(): number {
    if (this.form.modalidad === 'CONTADO') return 0;
    if (this.form.montoCuota != null) return this.form.montoCuota;
    return this.parametro?.montoCuota ?? 50;
  }

  get saldoComisionCalc(): number {
    return Math.max(0, Math.round((this.comisionTotalCalc - this.inicialTotalCalc) * 100) / 100);
  }

  onPorcentajeAnticipoChange(valor: number | null): void {
    this.form.porcentajeAnticipo = valor;
    this.recalcularRepartos();
  }

  onMontoCuotaChange(valor: number | null): void {
    this.form.montoCuota = valor;
    this.recalcularRepartos();
  }

  sociosDisponiblesPara(indice: number): Asociado[] {
    const usados = this.repartos
      .filter((_, i) => i !== indice)
      .map(r => r.idSocio)
      .filter((id): id is number => id != null);
    return this.socios.filter(s => s.id != null && !usados.includes(s.id));
  }

  agregarReparto(): void {
    if (this.repartos.length >= 2) {
      this.alert.toastInfo('Máximo 2 vendedores en el reparto');
      return;
    }
    this.repartos.push({
      idSocio: null,
      participaInicial: true,
      inicialModo: 'PCT',
      porcentajeInicial: 50,
      montoInicial: this.calcularMontoInicial(50),
      participaCuotas: true,
      cuotasModo: 'PCT',
      porcentajeCuotas: 50,
      montoCuotaSocio: this.calcularMontoCuota(50)
    });
  }

  onParticipaJefeChange(participaJefe: boolean): void {
    this.form.participaJefe = participaJefe;
    if (participaJefe) {
      this.repartos = [];
      this.recalcularRepartos();
      return;
    }
    const principal = this.form.idVendedorAsociado;
    this.repartos = [];
    this.agregarReparto();
    this.agregarReparto();
    if (principal != null) {
      this.repartos[0].idSocio = principal;
    }
    this.form.idVendedorAsociado = null;
    this.recalcularRepartos();
  }

  quitarReparto(indice: number): void {
    this.repartos.splice(indice, 1);
  }

  onToggleInicial(r: RepartoForm, valor: boolean): void {
    r.participaInicial = valor;
  }

  onToggleCuotas(r: RepartoForm, valor: boolean): void {
    r.participaCuotas = valor;
  }

  onPctInicial(r: RepartoForm, valor: number | null): void {
    r.porcentajeInicial = valor;
    r.inicialModo = 'PCT';
    r.montoInicial = this.calcularMontoInicial(valor);
  }

  onMontoInicial(r: RepartoForm, valor: number | null): void {
    r.montoInicial = valor;
    r.inicialModo = 'MONTO';
    r.porcentajeInicial = this.calcularPct(valor, this.inicialTotalCalc);
  }

  onPctCuota(r: RepartoForm, valor: number | null): void {
    r.porcentajeCuotas = valor;
    r.cuotasModo = 'PCT';
    r.montoCuotaSocio = this.calcularMontoCuota(valor);
  }

  onMontoCuotaSocio(r: RepartoForm, valor: number | null): void {
    r.montoCuotaSocio = valor;
    r.cuotasModo = 'MONTO';
    r.porcentajeCuotas = this.calcularPct(valor, this.cuotaBaseCalc);
  }

  recalcularRepartos(): void {
    for (const r of this.repartos) {
      if (r.inicialModo === 'PCT') {
        r.montoInicial = this.calcularMontoInicial(r.porcentajeInicial);
      } else {
        r.porcentajeInicial = this.calcularPct(r.montoInicial, this.inicialTotalCalc);
      }
      if (r.cuotasModo === 'PCT') {
        r.montoCuotaSocio = this.calcularMontoCuota(r.porcentajeCuotas);
      } else {
        r.porcentajeCuotas = this.calcularPct(r.montoCuotaSocio, this.cuotaBaseCalc);
      }
    }
  }

  sumaInicialSocios(): number {
    const s = this.repartos
      .filter(r => r.participaInicial)
      .reduce((acc, r) => acc + this.shareInicial(r), 0);
    return Math.round(s * 100) / 100;
  }

  sumaCuotaSocios(): number {
    const s = this.repartos
      .filter(r => r.participaCuotas)
      .reduce((acc, r) => acc + this.shareCuota(r), 0);
    return Math.round(s * 100) / 100;
  }

  miParteInicial(): number {
    return Math.max(0, Math.round((this.inicialTotalCalc - this.sumaInicialSocios()) * 100) / 100);
  }

  miParteCuota(): number {
    return Math.max(0, Math.round((this.cuotaBaseCalc - this.sumaCuotaSocios()) * 100) / 100);
  }

  private shareInicial(r: RepartoForm): number {
    if (!r.participaInicial) return 0;
    return r.inicialModo === 'MONTO'
      ? (r.montoInicial || 0)
      : (this.calcularMontoInicial(r.porcentajeInicial) || 0);
  }

  private shareCuota(r: RepartoForm): number {
    if (!r.participaCuotas) return 0;
    return r.cuotasModo === 'MONTO'
      ? (r.montoCuotaSocio || 0)
      : (this.calcularMontoCuota(r.porcentajeCuotas) || 0);
  }

  private calcularMontoInicial(pct: number | null): number | null {
    if (pct == null) return null;
    return Math.round(this.inicialTotalCalc * (pct / 100) * 100) / 100;
  }

  private calcularMontoCuota(pct: number | null): number | null {
    if (pct == null) return null;
    return Math.round(this.cuotaBaseCalc * (pct / 100) * 100) / 100;
  }

  private calcularPct(monto: number | null, base: number): number | null {
    if (monto == null || base <= 0) return null;
    return Math.round((monto / base) * 100 * 100) / 100;
  }

  // ── Cuotas (misma lógica que la vista "registrar contrato") ────────────────

  /** Saldo a financiar = max(0, total de venta − inicial). */
  get saldoCalc(): number {
    return Math.max(0, (this.form.precioVenta || 0) - (this.form.montoInicial || 0));
  }

  /** Cuota mensual = piso(saldo / n° de cuotas). */
  get cuotaMensual(): number {
    const n = this.form.numCuotas || 0;
    return n > 0 ? Math.floor(this.saldoCalc / n) : 0;
  }

  /** Última cuota: absorbe el residuo (saldo − cuota × (n−1)). */
  get ultimaCuota(): number {
    const n = this.form.numCuotas || 0;
    if (n <= 0) return 0;
    return this.saldoCalc - this.cuotaMensual * (n - 1);
  }

  get tieneResiduo(): boolean {
    return this.ultimaCuota !== this.cuotaMensual;
  }

  formatearMoneda(v: number): string {
    return '$ ' + new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(v || 0);
  }

  guardar(): void {
    if (this.guardando) return;

    if (!this.form.idEmpresa) {
      this.alert.toastWarning('Seleccione una empresa');
      return;
    }
    if (!this.form.idProyecto) {
      this.alert.toastWarning('Seleccione un programa');
      return;
    }
    if (this.lotesSeleccionados.length === 0) {
      this.alert.toastWarning('Agregue al menos un lote');
      return;
    }
    if (this.clientesSeleccionados.length === 0) {
      this.alert.toastWarning('Agregue al menos un cliente');
      return;
    }
    const fechaVenta = this.form.fechaVenta;
    if (!fechaVenta) {
      this.alert.toastWarning('Indique la fecha de la venta');
      return;
    }
    const precio = this.num(this.form.precioVenta);
    if (precio == null || precio <= 0) {
      this.alert.toastWarning('El precio de venta debe ser mayor a 0');
      return;
    }

    const modalidad = this.form.modalidad;
    const participaJefe = this.form.participaJefe !== false;
    const dto: VentaCrear = {
      idsLotes: this.lotesSeleccionados.map(l => l.id!),
      idsClientes: this.clientesSeleccionados.map(c => c.id!),
      fechaVenta,
      precioVenta: precio,
      modalidad,
      idVendedorAsociado: this.form.idVendedorAsociado,
      participaJefe
    };

    if (modalidad === 'FINANCIADO') {
      const inicial = this.num(this.form.montoInicial);
      if (inicial == null || inicial <= 0) {
        this.alert.toastWarning('Indique el monto inicial (mayor a 0)');
        return;
      }
      if (inicial >= precio) {
        this.alert.toastWarning('La inicial debe ser menor al precio de venta');
        return;
      }
      if (this.form.numCuotas != null &&
          (this.form.numCuotas < 0 || this.form.numCuotas > this.maxCuotasVenta)) {
        this.alert.toastWarning(
          `El número de cuotas debe estar entre 0 y ${this.maxCuotasVenta}`);
        return;
      }
      dto.montoInicial = inicial;
    }

    const comision = this.num(this.form.comisionManual);
    if (this.form.comisionManual != null && comision == null) {
      this.alert.toastWarning('La comisión manual debe ser un número válido');
      return;
    }
    if (comision != null) {
      dto.comisionManual = comision;
    }

    // ── Reparto con socios (opcional, máx. 2) ─────────────────────────────
    const repartosActivos = this.repartos.filter(r => r.idSocio != null);
    if (this.repartos.length > 0 && repartosActivos.length !== this.repartos.length) {
      this.alert.toastWarning('Seleccione el socio en cada reparto o quítelo');
      return;
    }
    if (!participaJefe) {
      if (repartosActivos.length !== 2) {
        this.alert.toastWarning('Si el jefe no participa, debe repartir entre dos vendedores asociados');
        return;
      }
    }
    const idsSocios = repartosActivos.map(r => r.idSocio!);
    if (new Set(idsSocios).size !== idsSocios.length) {
      this.alert.toastWarning('No puede repetir el mismo socio');
      return;
    }
    if (this.sumaInicialSocios() > this.inicialTotalCalc + 0.01) {
      this.alert.toastWarning('El reparto del pago inicial supera el anticipo');
      return;
    }
    if (modalidad === 'FINANCIADO' && this.saldoComisionCalc > 0
        && this.sumaCuotaSocios() > this.cuotaBaseCalc + 0.01) {
      this.alert.toastWarning('El reparto por letra supera el monto de la cuota');
      return;
    }
    if (!participaJefe) {
      if (this.inicialTotalCalc > 0
          && Math.abs(this.sumaInicialSocios() - this.inicialTotalCalc) > 0.01) {
        this.alert.toastWarning('El reparto del pago inicial entre los vendedores debe sumar el 100%');
        return;
      }
      if (modalidad === 'FINANCIADO'
          && Math.abs(this.sumaCuotaSocios() - this.cuotaBaseCalc) > 0.01) {
        this.alert.toastWarning('El reparto de las letras entre los vendedores debe sumar el 100%');
        return;
      }
      dto.idVendedorAsociado = repartosActivos[0].idSocio;
    }
    if (repartosActivos.length > 0) {
      dto.socios = repartosActivos.map((r): ComisionRepartoSocio => ({
        idSocio: r.idSocio!,
        participaInicial: r.participaInicial,
        porcentajeInicial: r.participaInicial ? (r.porcentajeInicial ?? 0) / 100 : null,
        montoInicial: r.participaInicial && r.inicialModo === 'MONTO' ? r.montoInicial : null,
        participaCuotas: r.participaCuotas,
        porcentajeCuotas: r.participaCuotas ? (r.porcentajeCuotas ?? 0) / 100 : null,
        montoCuotaSocio: r.participaCuotas && r.cuotasModo === 'MONTO' ? r.montoCuotaSocio : null
      }));
    }
    if (this.form.porcentajeAnticipo != null) {
      dto.porcentajeAnticipo = this.form.porcentajeAnticipo / 100;
    }
    if (this.form.montoCuota != null) {
      dto.montoCuota = this.form.montoCuota;
    }

    if (this.form.notas.trim()) {
      dto.notas = this.form.notas.trim();
    }

    this.guardando = true;
    this.ventaService.crear(dto).subscribe({
      next: () => {
        this.guardando = false;
        this.cerrarModal();
        const n = this.lotesSeleccionados.length;
        this.alert.success(`Venta registrada con ${n} lote(s). Comisión generada.`);
        this.cargar();
      },
      error: (err) => {
        this.guardando = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo registrar la venta', 'Error');
      }
    });
  }

  // ── Detalle ───────────────────────────────────────────────────────────────

  get pagosDetalle(): PagoComision[] {
    return (this.detalle?.pagos || []) as PagoComision[];
  }

  abrirDetalle(v: VentaListado): void {
    this.detalleAbierto = true;
    this.detalle = null;
    this.cargandoDetalle = true;
    this.ventaService.obtener(v.id).subscribe({
      next: (data) => {
        this.detalle = data;
        this.cargandoDetalle = false;
      },
      error: (err) => {
        this.cargandoDetalle = false;
        this.detalleAbierto = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudo cargar el detalle de la venta', 'Error');
      }
    });
  }

  cerrarDetalle(): void {
    this.detalleAbierto = false;
    this.detalle = null;
  }

  // ── Editar vendedores ─────────────────────────────────────────────────────

  get editSumaInicial(): number {
    const suma = this.editRepartos
      .reduce((acc, r) => acc + (Number(r.porcentajeInicial) || 0), 0);
    return Math.round(suma * 100) / 100;
  }

  get editSumaCuotas(): number {
    const suma = this.editRepartos
      .reduce((acc, r) => acc + (Number(r.porcentajeCuotas) || 0), 0);
    return Math.round(suma * 100) / 100;
  }

  asociadosDisponiblesEdit(indice: number): Asociado[] {
    const usados = this.editRepartos
      .filter((_, i) => i !== indice)
      .map(r => r.idSocio)
      .filter((id): id is number => id != null);
    return this.asociados.filter(a => a.id != null && !usados.includes(a.id));
  }

  abrirEditarVendedores(v: VentaListado): void {
    this.editVentaId = v.id;
    this.editVentaEtiqueta = v.loteEtiqueta;
    this.vendedoresAbierto = true;
    this.cargandoVendedores = true;
    this.editModalidad = (v.modalidad || 'FINANCIADO').toUpperCase();
    this.editPrecioVenta = v.precioVenta != null ? Number(v.precioVenta) : null;
    this.editMontoInicial = v.montoInicial != null ? Number(v.montoInicial) : null;
    this.editParticipaJefe = v.participaJefe !== false;
    this.editIdVendedorAsociado = v.idVendedorAsociado ?? null;
    this.editRepartos = [];
    this.ventaService.obtenerVendedores(v.id).subscribe({
      next: (r) => {
        this.cargandoVendedores = false;
        this.editModalidad = (r.modalidad || v.modalidad || 'FINANCIADO').toUpperCase();
        this.editPrecioVenta = r.precioVenta != null
          ? Number(r.precioVenta) : (v.precioVenta != null ? Number(v.precioVenta) : null);
        this.editMontoInicial = r.montoInicial != null
          ? Number(r.montoInicial) : (v.montoInicial != null ? Number(v.montoInicial) : null);
        if (this.editModalidad === 'CONTADO') {
          this.editMontoInicial = this.editPrecioVenta;
        }
        this.editParticipaJefe = r.participaJefe !== false;
        this.editIdVendedorAsociado = r.idVendedorAsociado ?? null;
        const socios = r.socios || [];
        if (!this.editParticipaJefe) {
          this.editRepartos = socios.slice(0, 2).map(s => ({
            idSocio: s.idSocio,
            porcentajeInicial: s.porcentajeInicial != null
              ? Math.round(Number(s.porcentajeInicial) * 100 * 100) / 100
              : 50,
            porcentajeCuotas: s.porcentajeCuotas != null
              ? Math.round(Number(s.porcentajeCuotas) * 100 * 100) / 100
              : 50
          }));
          while (this.editRepartos.length < 2) {
            this.editRepartos.push({ idSocio: null, porcentajeInicial: 50, porcentajeCuotas: 50 });
          }
        } else {
          if (this.editIdVendedorAsociado == null && socios.length > 0) {
            this.editIdVendedorAsociado = socios[0].idSocio;
          }
          this.editRepartos = [];
        }
      },
      error: (err) => {
        this.cargandoVendedores = false;
        this.vendedoresAbierto = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudieron cargar los vendedores', 'Error');
      }
    });
  }

  cerrarEditarVendedores(): void {
    if (this.guardandoVendedores) return;
    this.vendedoresAbierto = false;
    this.editVentaId = null;
    this.editRepartos = [];
  }

  onEditPrecioVentaChange(valor: number | null): void {
    this.editPrecioVenta = valor;
    if (this.editModalidad === 'CONTADO') {
      this.editMontoInicial = valor;
    }
  }

  onEditParticipaJefeChange(participaJefe: boolean): void {
    this.editParticipaJefe = participaJefe;
    if (participaJefe) {
      this.editRepartos = [];
      return;
    }
    const principal = this.editIdVendedorAsociado;
    this.editRepartos = [
      { idSocio: principal, porcentajeInicial: 50, porcentajeCuotas: 50 },
      { idSocio: null, porcentajeInicial: 50, porcentajeCuotas: 50 }
    ];
    this.editIdVendedorAsociado = null;
  }

  guardarVendedores(): void {
    if (this.guardandoVendedores || this.editVentaId == null) return;
    const precio = this.num(this.editPrecioVenta);
    if (precio == null || precio <= 0) {
      this.alert.toastWarning('El costo total debe ser mayor a 0');
      return;
    }
    let inicial: number | null;
    if (this.editModalidad === 'CONTADO') {
      inicial = precio;
    } else {
      inicial = this.num(this.editMontoInicial);
      if (inicial == null || inicial <= 0) {
        this.alert.toastWarning('La inicial debe ser mayor a 0');
        return;
      }
      if (inicial >= precio) {
        this.alert.toastWarning('La inicial debe ser menor al costo total');
        return;
      }
    }
    const dto: VentaVendedores = {
      participaJefe: this.editParticipaJefe,
      precioVenta: precio,
      montoInicial: inicial
    };
    if (this.editParticipaJefe) {
      dto.idVendedorAsociado = this.editIdVendedorAsociado;
      dto.socios = this.editIdVendedorAsociado != null ? [{
        idSocio: this.editIdVendedorAsociado,
        participaInicial: true,
        porcentajeInicial: 0.5,
        montoInicial: null,
        participaCuotas: true,
        porcentajeCuotas: 0.5,
        montoCuotaSocio: null
      }] : [];
    } else {
      if (this.editRepartos.length !== 2 || this.editRepartos.some(r => r.idSocio == null)) {
        this.alert.toastWarning('Seleccione los dos vendedores asociados');
        return;
      }
      const ids = this.editRepartos.map(r => r.idSocio!);
      if (new Set(ids).size !== 2) {
        this.alert.toastWarning('Los dos vendedores deben ser distintos');
        return;
      }
      if (Math.abs(this.editSumaInicial - 100) > 0.01
          || Math.abs(this.editSumaCuotas - 100) > 0.01) {
        this.alert.toastWarning('El reparto de inicial y letras debe sumar 100%');
        return;
      }
      dto.idVendedorAsociado = ids[0];
      dto.socios = this.editRepartos.map(r => ({
        idSocio: r.idSocio!,
        participaInicial: true,
        porcentajeInicial: (Number(r.porcentajeInicial) || 0) / 100,
        montoInicial: null,
        participaCuotas: true,
        porcentajeCuotas: (Number(r.porcentajeCuotas) || 0) / 100,
        montoCuotaSocio: null
      }));
    }

    this.guardandoVendedores = true;
    this.ventaService.actualizarVendedores(this.editVentaId, dto).subscribe({
      next: () => {
        this.guardandoVendedores = false;
        this.cerrarEditarVendedores();
        this.alert.success('Vendedores actualizados');
        this.cargar();
      },
      error: (err) => {
        this.guardandoVendedores = false;
        this.alert.toastError(err?.error?.mensaje || 'No se pudieron actualizar los vendedores', 'Error');
      }
    });
  }

  anular(id: number): void {
    Swal.fire({
      title: 'Anular venta',
      html: `¿Anular la venta <strong>#${id}</strong>?<br><small>La comisión generada también dejará de estar activa y los lotes volverán a estar disponibles.</small>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, anular',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#ef4444'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.ventaService.anular(id).subscribe({
        next: () => {
          this.alert.success('Venta anulada');
          if (this.detalleAbierto) {
            this.cerrarDetalle();
          }
          this.cargar();
        },
        error: (err) => {
          this.alert.toastError(err?.error?.mensaje || 'No se pudo anular la venta', 'Error');
        }
      });
    });
  }

  aprobar(id: number): void {
    Swal.fire({
      title: 'Aprobar venta',
      html: `¿Confirmar la venta <strong>#${id}</strong>?<br><small>Se generará la comisión y el lote quedará vendido.</small>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Sí, aprobar',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.ventaService.aprobar(id).subscribe({
        next: () => {
          this.alert.success('Venta aprobada');
          this.cargar();
        },
        error: (err) => {
          this.alert.toastError(err?.error?.mensaje || 'No se pudo aprobar la venta', 'Error');
        }
      });
    });
  }

  rechazar(id: number): void {
    Swal.fire({
      title: 'Rechazar venta',
      html: `¿Rechazar la venta <strong>#${id}</strong>?<br><small>No se generará comisión.</small>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, rechazar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#ef4444'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.ventaService.rechazar(id).subscribe({
        next: () => {
          this.alert.success('Venta rechazada');
          this.cargar();
        },
        error: (err) => {
          this.alert.toastError(err?.error?.mensaje || 'No se pudo rechazar la venta', 'Error');
        }
      });
    });
  }

  eliminar(id: number): void {
    Swal.fire({
      title: 'Eliminar venta',
      html: `¿Eliminar definitivamente la venta <strong>#${id}</strong>?<br><small>Se borrarán su comisión y pagos. Úsalo solo para datos de prueba.</small>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#ef4444'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.ventaService.eliminar(id).subscribe({
        next: () => {
          this.alert.success('Venta eliminada');
          if (this.detalleAbierto) {
            this.cerrarDetalle();
          }
          this.cargar();
        },
        error: (err) => {
          this.alert.toastError(err?.error?.mensaje || 'No se pudo eliminar la venta', 'Error');
        }
      });
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  hoy(): string {
    const d = new Date();
    const mes = String(d.getMonth() + 1).padStart(2, '0');
    const dia = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mes}-${dia}`;
  }

  claseModalidad(modalidad: string): string {
    return modalidad === 'CONTADO' ? 'badge-info' : 'badge-warning';
  }

  claseEstadoVenta(estado: string): string {
    switch (estado) {
      case 'ACTIVA':
        return 'badge-activo';
      case 'PENDIENTE':
        return 'badge-warning';
      default:
        return 'badge-inactivo';
    }
  }

  claseEstadoComision(estado?: string): string {
    switch (estado) {
      case 'PAGADA':
        return 'badge-activo';
      case 'PAGADA_PARCIAL':
        return 'badge-info';
      default:
        return 'badge-warning';
    }
  }

  etiquetaTipoPago(p: PagoComision): string {
    switch (p.tipo) {
      case 'ANTICIPO':
        return 'Anticipo';
      case 'TOTAL':
        return 'Total';
      default:
        return p.numeroCuota != null ? `Cuota #${p.numeroCuota}` : 'Cuota';
    }
  }

  private num(valor: unknown): number | null {
    return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
  }

  private formVacio(): VentaForm {
    return {
      idEmpresa: null,
      idProyecto: null,
      idVendedorAsociado: null,
      participaJefe: true,
      fechaVenta: this.hoy(),
      precioVenta: null,
      modalidad: 'CONTADO',
      montoInicial: null,
      numCuotas: null,
      comisionManual: null,
      porcentajeAnticipo: null,
      montoCuota: null,
      notas: ''
    };
  }
}
