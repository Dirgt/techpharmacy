export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      api_keys: {
        Row: {
          created_at: string
          created_by: string | null
          drogueria_id: string
          estado: string
          expires_at: string | null
          id: string
          key_hash: string
          key_prefix: string
          last_used_at: string | null
          nombre: string
          scopes: string[]
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          drogueria_id: string
          estado?: string
          expires_at?: string | null
          id?: string
          key_hash: string
          key_prefix: string
          last_used_at?: string | null
          nombre: string
          scopes?: string[]
        }
        Update: {
          created_at?: string
          created_by?: string | null
          drogueria_id?: string
          estado?: string
          expires_at?: string | null
          id?: string
          key_hash?: string
          key_prefix?: string
          last_used_at?: string | null
          nombre?: string
          scopes?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "api_keys_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
        ]
      }
      api_rate_limits: {
        Row: {
          api_key_id: string
          request_count: number
          updated_at: string
          window_started_at: string
        }
        Insert: {
          api_key_id: string
          request_count?: number
          updated_at?: string
          window_started_at?: string
        }
        Update: {
          api_key_id?: string
          request_count?: number
          updated_at?: string
          window_started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_rate_limits_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: true
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      auditoria_inventario: {
        Row: {
          accion: string
          campo_modificado: string | null
          created_at: string | null
          detalles: string | null
          drogueria_id: string
          id: string
          inventario_id: string | null
          operador: string | null
          valor_anterior: string | null
          valor_nuevo: string | null
        }
        Insert: {
          accion: string
          campo_modificado?: string | null
          created_at?: string | null
          detalles?: string | null
          drogueria_id?: string
          id?: string
          inventario_id?: string | null
          operador?: string | null
          valor_anterior?: string | null
          valor_nuevo?: string | null
        }
        Update: {
          accion?: string
          campo_modificado?: string | null
          created_at?: string | null
          detalles?: string | null
          drogueria_id?: string
          id?: string
          inventario_id?: string | null
          operador?: string | null
          valor_anterior?: string | null
          valor_nuevo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "auditoria_inventario_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auditoria_inventario_inventario_id_fkey"
            columns: ["inventario_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auditoria_inventario_inventario_id_fkey"
            columns: ["inventario_id"]
            isOneToOne: false
            referencedRelation: "vista_inventario_completo"
            referencedColumns: ["inventario_id"]
          },
        ]
      }
      caja_sesiones: {
        Row: {
          abierto_por: string
          cerrado_por: string | null
          diferencia: number | null
          drogueria_id: string
          estado: string | null
          fecha_apertura: string | null
          fecha_cierre: string | null
          id: string
          monto_apertura: number
          monto_cierre: number | null
          monto_esperado: number | null
        }
        Insert: {
          abierto_por: string
          cerrado_por?: string | null
          diferencia?: number | null
          drogueria_id?: string
          estado?: string | null
          fecha_apertura?: string | null
          fecha_cierre?: string | null
          id?: string
          monto_apertura: number
          monto_cierre?: number | null
          monto_esperado?: number | null
        }
        Update: {
          abierto_por?: string
          cerrado_por?: string | null
          diferencia?: number | null
          drogueria_id?: string
          estado?: string | null
          fecha_apertura?: string | null
          fecha_cierre?: string | null
          id?: string
          monto_apertura?: number
          monto_cierre?: number | null
          monto_esperado?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "caja_sesiones_abierto_por_fkey"
            columns: ["abierto_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caja_sesiones_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
        ]
      }
      clientes: {
        Row: {
          ciudad: string | null
          condicion_pago_default: number | null
          created_at: string | null
          descuento_default: number | null
          direccion: string | null
          documento: string | null
          drogueria_id: string
          email: string | null
          id: string
          iva_default: number | null
          nombre: string
          telefono: string | null
          tipo_cliente: string | null
          tipo_doc: string | null
          updated_at: string | null
        }
        Insert: {
          ciudad?: string | null
          condicion_pago_default?: number | null
          created_at?: string | null
          descuento_default?: number | null
          direccion?: string | null
          documento?: string | null
          drogueria_id?: string
          email?: string | null
          id?: string
          iva_default?: number | null
          nombre: string
          telefono?: string | null
          tipo_cliente?: string | null
          tipo_doc?: string | null
          updated_at?: string | null
        }
        Update: {
          ciudad?: string | null
          condicion_pago_default?: number | null
          created_at?: string | null
          descuento_default?: number | null
          direccion?: string | null
          documento?: string | null
          drogueria_id?: string
          email?: string | null
          id?: string
          iva_default?: number | null
          nombre?: string
          telefono?: string | null
          tipo_cliente?: string | null
          tipo_doc?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clientes_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
        ]
      }
      compra_detalles: {
        Row: {
          cantidad: number
          compra_id: string | null
          costo_unitario: number
          drogueria_id: string
          fecha_vencimiento: string | null
          id: string
          lote: string | null
          producto_id: string | null
          subtotal: number
        }
        Insert: {
          cantidad?: number
          compra_id?: string | null
          costo_unitario?: number
          drogueria_id?: string
          fecha_vencimiento?: string | null
          id?: string
          lote?: string | null
          producto_id?: string | null
          subtotal?: number
        }
        Update: {
          cantidad?: number
          compra_id?: string | null
          costo_unitario?: number
          drogueria_id?: string
          fecha_vencimiento?: string | null
          id?: string
          lote?: string | null
          producto_id?: string | null
          subtotal?: number
        }
        Relationships: [
          {
            foreignKeyName: "compra_detalles_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "compras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_detalles_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_detalles_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_detalles_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "vista_inventario_completo"
            referencedColumns: ["producto_id"]
          },
        ]
      }
      compras: {
        Row: {
          caja_sesion_id: string | null
          created_at: string | null
          drogueria_id: string
          estado_pago: string
          estado_recepcion: string | null
          fecha_emision: string
          id: string
          metodo_pago: string | null
          numero_factura: string
          observaciones_recepcion: string | null
          proveedor_id: string | null
          total: number
        }
        Insert: {
          caja_sesion_id?: string | null
          created_at?: string | null
          drogueria_id?: string
          estado_pago?: string
          estado_recepcion?: string | null
          fecha_emision?: string
          id?: string
          metodo_pago?: string | null
          numero_factura: string
          observaciones_recepcion?: string | null
          proveedor_id?: string | null
          total?: number
        }
        Update: {
          caja_sesion_id?: string | null
          created_at?: string | null
          drogueria_id?: string
          estado_pago?: string
          estado_recepcion?: string | null
          fecha_emision?: string
          id?: string
          metodo_pago?: string | null
          numero_factura?: string
          observaciones_recepcion?: string | null
          proveedor_id?: string | null
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "compras_caja_sesion_id_fkey"
            columns: ["caja_sesion_id"]
            isOneToOne: false
            referencedRelation: "caja_sesiones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compras_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compras_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      cronogramas: {
        Row: {
          creado_por: string | null
          created_at: string | null
          drogueria_id: string
          fecha: string
          id: string
          turno: string
          usuario_id: string
        }
        Insert: {
          creado_por?: string | null
          created_at?: string | null
          drogueria_id?: string
          fecha: string
          id?: string
          turno: string
          usuario_id: string
        }
        Update: {
          creado_por?: string | null
          created_at?: string | null
          drogueria_id?: string
          fecha?: string
          id?: string
          turno?: string
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cronogramas_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cronogramas_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      devoluciones: {
        Row: {
          abono_credito: number
          caja_sesion_id: string | null
          costo: number
          created_at: string
          drogueria_id: string
          estimado: boolean
          factura_id: string
          id: string
          items: Json
          iva: number
          metodo_reembolso: string | null
          motivo: string
          neto: number
          reembolso: number
          registrado_por: string | null
          reintegrado: boolean
          total: number
        }
        Insert: {
          abono_credito?: number
          caja_sesion_id?: string | null
          costo?: number
          created_at?: string
          drogueria_id: string
          estimado?: boolean
          factura_id: string
          id?: string
          items: Json
          iva: number
          metodo_reembolso?: string | null
          motivo: string
          neto: number
          reembolso?: number
          registrado_por?: string | null
          reintegrado?: boolean
          total: number
        }
        Update: {
          abono_credito?: number
          caja_sesion_id?: string | null
          costo?: number
          created_at?: string
          drogueria_id?: string
          estimado?: boolean
          factura_id?: string
          id?: string
          items?: Json
          iva?: number
          metodo_reembolso?: string | null
          motivo?: string
          neto?: number
          reembolso?: number
          registrado_por?: string | null
          reintegrado?: boolean
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "devoluciones_caja_sesion_id_fkey"
            columns: ["caja_sesion_id"]
            isOneToOne: false
            referencedRelation: "caja_sesiones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devoluciones_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devoluciones_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devoluciones_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "vista_cartera"
            referencedColumns: ["id"]
          },
        ]
      }
      devoluciones_proveedor: {
        Row: {
          blisters: number
          cajas: number
          costo_total: number
          created_at: string
          created_by: string | null
          detalle: string | null
          drogueria_id: string
          estado: string
          fecha_vencimiento: string | null
          id: string
          inventario_id: string | null
          lote: string
          lote_id: string | null
          motivo: string
          nota_credito_numero: string | null
          nota_credito_valor: number | null
          producto_id: string | null
          producto_nombre: string
          proveedor_id: string | null
          proveedor_nombre: string
          resolucion_detalle: string | null
          resuelta_at: string | null
          resuelta_por: string | null
          unidades: number
        }
        Insert: {
          blisters?: number
          cajas?: number
          costo_total?: number
          created_at?: string
          created_by?: string | null
          detalle?: string | null
          drogueria_id: string
          estado?: string
          fecha_vencimiento?: string | null
          id?: string
          inventario_id?: string | null
          lote: string
          lote_id?: string | null
          motivo: string
          nota_credito_numero?: string | null
          nota_credito_valor?: number | null
          producto_id?: string | null
          producto_nombre: string
          proveedor_id?: string | null
          proveedor_nombre: string
          resolucion_detalle?: string | null
          resuelta_at?: string | null
          resuelta_por?: string | null
          unidades?: number
        }
        Update: {
          blisters?: number
          cajas?: number
          costo_total?: number
          created_at?: string
          created_by?: string | null
          detalle?: string | null
          drogueria_id?: string
          estado?: string
          fecha_vencimiento?: string | null
          id?: string
          inventario_id?: string | null
          lote?: string
          lote_id?: string | null
          motivo?: string
          nota_credito_numero?: string | null
          nota_credito_valor?: number | null
          producto_id?: string | null
          producto_nombre?: string
          proveedor_id?: string | null
          proveedor_nombre?: string
          resolucion_detalle?: string | null
          resuelta_at?: string | null
          resuelta_por?: string | null
          unidades?: number
        }
        Relationships: [
          {
            foreignKeyName: "devoluciones_proveedor_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devoluciones_proveedor_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devoluciones_proveedor_inventario_id_fkey"
            columns: ["inventario_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devoluciones_proveedor_inventario_id_fkey"
            columns: ["inventario_id"]
            isOneToOne: false
            referencedRelation: "vista_inventario_completo"
            referencedColumns: ["inventario_id"]
          },
          {
            foreignKeyName: "devoluciones_proveedor_lote_id_fkey"
            columns: ["lote_id"]
            isOneToOne: false
            referencedRelation: "inventario_lotes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devoluciones_proveedor_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devoluciones_proveedor_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "vista_inventario_completo"
            referencedColumns: ["producto_id"]
          },
          {
            foreignKeyName: "devoluciones_proveedor_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devoluciones_proveedor_resuelta_por_fkey"
            columns: ["resuelta_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      droguerias: {
        Row: {
          config_ambiental: Json
          created_at: string | null
          descuento_max_vendedor: number
          direccion: string | null
          estado: string
          fecha_vencimiento: string | null
          id: string
          max_usuarios: number
          mensaje_pie_factura: string | null
          motivo_suspension: string | null
          nit: string | null
          nombre: string
          plan: string
          prefijo_factura: string | null
          regimen: string | null
          resolucion_dian: string | null
          subdominio: string
          telefono: string | null
          ultimo_consecutivo_factura: number
          url_personalizada: string | null
        }
        Insert: {
          config_ambiental?: Json
          created_at?: string | null
          descuento_max_vendedor?: number
          direccion?: string | null
          estado?: string
          fecha_vencimiento?: string | null
          id?: string
          max_usuarios?: number
          mensaje_pie_factura?: string | null
          motivo_suspension?: string | null
          nit?: string | null
          nombre: string
          plan?: string
          prefijo_factura?: string | null
          regimen?: string | null
          resolucion_dian?: string | null
          subdominio: string
          telefono?: string | null
          ultimo_consecutivo_factura?: number
          url_personalizada?: string | null
        }
        Update: {
          config_ambiental?: Json
          created_at?: string | null
          descuento_max_vendedor?: number
          direccion?: string | null
          estado?: string
          fecha_vencimiento?: string | null
          id?: string
          max_usuarios?: number
          mensaje_pie_factura?: string | null
          motivo_suspension?: string | null
          nit?: string | null
          nombre?: string
          plan?: string
          prefijo_factura?: string | null
          regimen?: string | null
          resolucion_dian?: string | null
          subdominio?: string
          telefono?: string | null
          ultimo_consecutivo_factura?: number
          url_personalizada?: string | null
        }
        Relationships: []
      }
      factura_abonos: {
        Row: {
          caja_sesion_id: string | null
          created_at: string
          drogueria_id: string
          factura_id: string
          id: string
          metodo_pago: string
          monto: number
          notas: string | null
          registrado_por: string | null
        }
        Insert: {
          caja_sesion_id?: string | null
          created_at?: string
          drogueria_id: string
          factura_id: string
          id?: string
          metodo_pago?: string
          monto: number
          notas?: string | null
          registrado_por?: string | null
        }
        Update: {
          caja_sesion_id?: string | null
          created_at?: string
          drogueria_id?: string
          factura_id?: string
          id?: string
          metodo_pago?: string
          monto?: number
          notas?: string | null
          registrado_por?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "factura_abonos_caja_sesion_id_fkey"
            columns: ["caja_sesion_id"]
            isOneToOne: false
            referencedRelation: "caja_sesiones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factura_abonos_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factura_abonos_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factura_abonos_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "vista_cartera"
            referencedColumns: ["id"]
          },
        ]
      }
      factura_detalles: {
        Row: {
          cantidad_blisters: number | null
          cantidad_cajas: number | null
          cantidad_unidades: number | null
          costo: number | null
          drogueria_id: string
          factura_id: string | null
          id: string
          iva_monto: number
          iva_porcentaje: number
          lotes_consumidos: Json | null
          precio_unitario: number
          precios: Json | null
          producto_id: string | null
        }
        Insert: {
          cantidad_blisters?: number | null
          cantidad_cajas?: number | null
          cantidad_unidades?: number | null
          costo?: number | null
          drogueria_id?: string
          factura_id?: string | null
          id?: string
          iva_monto?: number
          iva_porcentaje?: number
          lotes_consumidos?: Json | null
          precio_unitario: number
          precios?: Json | null
          producto_id?: string | null
        }
        Update: {
          cantidad_blisters?: number | null
          cantidad_cajas?: number | null
          cantidad_unidades?: number | null
          costo?: number | null
          drogueria_id?: string
          factura_id?: string | null
          id?: string
          iva_monto?: number
          iva_porcentaje?: number
          lotes_consumidos?: Json | null
          precio_unitario?: number
          precios?: Json | null
          producto_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "factura_detalles_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factura_detalles_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factura_detalles_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "vista_cartera"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factura_detalles_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factura_detalles_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "vista_inventario_completo"
            referencedColumns: ["producto_id"]
          },
        ]
      }
      facturas: {
        Row: {
          anulada_at: string | null
          anulada_por: string | null
          caja_sesion_id: string | null
          cliente_documento: string | null
          cliente_nombre: string | null
          condicion_pago_dias: number | null
          created_at: string | null
          descuento_monto: number | null
          descuento_porcentaje: number | null
          drogueria_id: string
          estado_pago: string | null
          fecha_vencimiento: string | null
          id: string
          iva_porcentaje: number | null
          iva_total: number | null
          metodo_pago: string | null
          monto_abonado: number
          motivo_anulacion: string | null
          numero: number
          orden_compra: string | null
          pago_efectivo: number
          pago_tarjeta: number
          pago_transferencia: number
          subtotal_bruto: number | null
          tipo_venta: string | null
          total: number | null
          total_devuelto: number
          vendedor_id: string
        }
        Insert: {
          anulada_at?: string | null
          anulada_por?: string | null
          caja_sesion_id?: string | null
          cliente_documento?: string | null
          cliente_nombre?: string | null
          condicion_pago_dias?: number | null
          created_at?: string | null
          descuento_monto?: number | null
          descuento_porcentaje?: number | null
          drogueria_id?: string
          estado_pago?: string | null
          fecha_vencimiento?: string | null
          id?: string
          iva_porcentaje?: number | null
          iva_total?: number | null
          metodo_pago?: string | null
          monto_abonado?: number
          motivo_anulacion?: string | null
          numero?: number
          orden_compra?: string | null
          pago_efectivo?: number
          pago_tarjeta?: number
          pago_transferencia?: number
          subtotal_bruto?: number | null
          tipo_venta?: string | null
          total?: number | null
          total_devuelto?: number
          vendedor_id: string
        }
        Update: {
          anulada_at?: string | null
          anulada_por?: string | null
          caja_sesion_id?: string | null
          cliente_documento?: string | null
          cliente_nombre?: string | null
          condicion_pago_dias?: number | null
          created_at?: string | null
          descuento_monto?: number | null
          descuento_porcentaje?: number | null
          drogueria_id?: string
          estado_pago?: string | null
          fecha_vencimiento?: string | null
          id?: string
          iva_porcentaje?: number | null
          iva_total?: number | null
          metodo_pago?: string | null
          monto_abonado?: number
          motivo_anulacion?: string | null
          numero?: number
          orden_compra?: string | null
          pago_efectivo?: number
          pago_tarjeta?: number
          pago_transferencia?: number
          subtotal_bruto?: number | null
          tipo_venta?: string | null
          total?: number | null
          total_devuelto?: number
          vendedor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "facturas_caja_sesion_id_fkey"
            columns: ["caja_sesion_id"]
            isOneToOne: false
            referencedRelation: "caja_sesiones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facturas_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facturas_vendedor_id_fkey"
            columns: ["vendedor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      gastos: {
        Row: {
          caja_sesion_id: string
          comprobante: string | null
          concepto: string
          created_at: string | null
          drogueria_id: string
          id: string
          monto: number
          tipo: string
        }
        Insert: {
          caja_sesion_id: string
          comprobante?: string | null
          concepto: string
          created_at?: string | null
          drogueria_id?: string
          id?: string
          monto: number
          tipo?: string
        }
        Update: {
          caja_sesion_id?: string
          comprobante?: string | null
          concepto?: string
          created_at?: string | null
          drogueria_id?: string
          id?: string
          monto?: number
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "gastos_caja_sesion_id_fkey"
            columns: ["caja_sesion_id"]
            isOneToOne: false
            referencedRelation: "caja_sesiones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gastos_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
        ]
      }
      inventario: {
        Row: {
          blisters: number
          blisters_por_caja: number
          cajas: number
          created_at: string | null
          drogueria_id: string
          fecha_vencimiento: string | null
          id: string
          lote: string | null
          margen_blister: number | null
          margen_unidad: number | null
          porcentaje_ganancia: number | null
          precio_blister: number | null
          precio_caja: number | null
          precio_unidad: number | null
          producto_id: string
          registro_invima: string | null
          seccion: string | null
          stock_minimo: number | null
          ubicacion: string | null
          unidades: number
          unidades_por_blister: number
          updated_at: string | null
          usuario_id: string | null
        }
        Insert: {
          blisters?: number
          blisters_por_caja?: number
          cajas?: number
          created_at?: string | null
          drogueria_id?: string
          fecha_vencimiento?: string | null
          id?: string
          lote?: string | null
          margen_blister?: number | null
          margen_unidad?: number | null
          porcentaje_ganancia?: number | null
          precio_blister?: number | null
          precio_caja?: number | null
          precio_unidad?: number | null
          producto_id: string
          registro_invima?: string | null
          seccion?: string | null
          stock_minimo?: number | null
          ubicacion?: string | null
          unidades?: number
          unidades_por_blister?: number
          updated_at?: string | null
          usuario_id?: string | null
        }
        Update: {
          blisters?: number
          blisters_por_caja?: number
          cajas?: number
          created_at?: string | null
          drogueria_id?: string
          fecha_vencimiento?: string | null
          id?: string
          lote?: string | null
          margen_blister?: number | null
          margen_unidad?: number | null
          porcentaje_ganancia?: number | null
          precio_blister?: number | null
          precio_caja?: number | null
          precio_unidad?: number | null
          producto_id?: string
          registro_invima?: string | null
          seccion?: string | null
          stock_minimo?: number | null
          ubicacion?: string | null
          unidades?: number
          unidades_por_blister?: number
          updated_at?: string | null
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventario_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: true
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: true
            referencedRelation: "vista_inventario_completo"
            referencedColumns: ["producto_id"]
          },
          {
            foreignKeyName: "inventario_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inventario_lotes: {
        Row: {
          blisters: number
          cajas: number
          costo_caja: number | null
          created_at: string
          drogueria_id: string
          fecha_vencimiento: string | null
          id: string
          inventario_id: string
          lote: string
          producto_id: string
          unidades: number
          updated_at: string
        }
        Insert: {
          blisters?: number
          cajas?: number
          costo_caja?: number | null
          created_at?: string
          drogueria_id?: string
          fecha_vencimiento?: string | null
          id?: string
          inventario_id: string
          lote?: string
          producto_id: string
          unidades?: number
          updated_at?: string
        }
        Update: {
          blisters?: number
          cajas?: number
          costo_caja?: number | null
          created_at?: string
          drogueria_id?: string
          fecha_vencimiento?: string | null
          id?: string
          inventario_id?: string
          lote?: string
          producto_id?: string
          unidades?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventario_lotes_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_lotes_inventario_id_fkey"
            columns: ["inventario_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_lotes_inventario_id_fkey"
            columns: ["inventario_id"]
            isOneToOne: false
            referencedRelation: "vista_inventario_completo"
            referencedColumns: ["inventario_id"]
          },
          {
            foreignKeyName: "inventario_lotes_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_lotes_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "vista_inventario_completo"
            referencedColumns: ["producto_id"]
          },
        ]
      }
      laboratorios: {
        Row: {
          created_at: string | null
          drogueria_id: string
          id: string
          nombre: string
        }
        Insert: {
          created_at?: string | null
          drogueria_id?: string
          id?: string
          nombre: string
        }
        Update: {
          created_at?: string | null
          drogueria_id?: string
          id?: string
          nombre?: string
        }
        Relationships: [
          {
            foreignKeyName: "laboratorios_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
        ]
      }
      login_rate_limits: {
        Row: {
          attempts: number
          blocked_until: string | null
          key_hash: string
          updated_at: string
          window_started_at: string
        }
        Insert: {
          attempts?: number
          blocked_until?: string | null
          key_hash: string
          updated_at?: string
          window_started_at?: string
        }
        Update: {
          attempts?: number
          blocked_until?: string | null
          key_hash?: string
          updated_at?: string
          window_started_at?: string
        }
        Relationships: []
      }
      logs_actividad: {
        Row: {
          accion: string
          created_at: string | null
          detalles: string
          drogueria_id: string
          entidad_id: string | null
          id: string
          tipo_entidad: string | null
          usuario_id: string | null
        }
        Insert: {
          accion: string
          created_at?: string | null
          detalles: string
          drogueria_id?: string
          entidad_id?: string | null
          id?: string
          tipo_entidad?: string | null
          usuario_id?: string | null
        }
        Update: {
          accion?: string
          created_at?: string | null
          detalles?: string
          drogueria_id?: string
          entidad_id?: string | null
          id?: string
          tipo_entidad?: string | null
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "logs_actividad_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
        ]
      }
      productos: {
        Row: {
          codigo: string
          created_at: string | null
          descripcion: string | null
          drogueria_id: string
          id: string
          iva_porcentaje: number
          laboratorio_id: string | null
          nombre: string
          principio_activo: string | null
          requiere_formula: boolean
          updated_at: string | null
        }
        Insert: {
          codigo: string
          created_at?: string | null
          descripcion?: string | null
          drogueria_id?: string
          id?: string
          iva_porcentaje?: number
          laboratorio_id?: string | null
          nombre: string
          principio_activo?: string | null
          requiere_formula?: boolean
          updated_at?: string | null
        }
        Update: {
          codigo?: string
          created_at?: string | null
          descripcion?: string | null
          drogueria_id?: string
          id?: string
          iva_porcentaje?: number
          laboratorio_id?: string | null
          nombre?: string
          principio_activo?: string | null
          requiere_formula?: boolean
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "productos_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "productos_laboratorio_id_fkey"
            columns: ["laboratorio_id"]
            isOneToOne: false
            referencedRelation: "laboratorios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "productos_laboratorio_id_fkey"
            columns: ["laboratorio_id"]
            isOneToOne: false
            referencedRelation: "vista_inventario_completo"
            referencedColumns: ["laboratorio_id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string | null
          drogueria_id: string | null
          full_name: string | null
          id: string
          role: string | null
          status: string | null
          updated_at: string | null
          username: string
        }
        Insert: {
          created_at?: string | null
          drogueria_id?: string | null
          full_name?: string | null
          id: string
          role?: string | null
          status?: string | null
          updated_at?: string | null
          username: string
        }
        Update: {
          created_at?: string | null
          drogueria_id?: string | null
          full_name?: string | null
          id?: string
          role?: string | null
          status?: string | null
          updated_at?: string | null
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
        ]
      }
      proveedores: {
        Row: {
          created_at: string | null
          dias_credito: number | null
          documento_nit: string | null
          drogueria_id: string
          email: string | null
          id: string
          nombre: string
          telefono: string | null
        }
        Insert: {
          created_at?: string | null
          dias_credito?: number | null
          documento_nit?: string | null
          drogueria_id?: string
          email?: string | null
          id?: string
          nombre: string
          telefono?: string | null
        }
        Update: {
          created_at?: string | null
          dias_credito?: number | null
          documento_nit?: string | null
          drogueria_id?: string
          email?: string | null
          id?: string
          nombre?: string
          telefono?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "proveedores_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
        ]
      }
      registros_ambientales: {
        Row: {
          area: string
          created_at: string
          drogueria_id: string
          fecha: string
          humedad: number | null
          id: string
          jornada: string
          observaciones: string | null
          registrado_nombre: string
          registrado_por: string | null
          temperatura: number
          updated_at: string
        }
        Insert: {
          area?: string
          created_at?: string
          drogueria_id: string
          fecha: string
          humedad?: number | null
          id?: string
          jornada: string
          observaciones?: string | null
          registrado_nombre: string
          registrado_por?: string | null
          temperatura: number
          updated_at?: string
        }
        Update: {
          area?: string
          created_at?: string
          drogueria_id?: string
          fecha?: string
          humedad?: number | null
          id?: string
          jornada?: string
          observaciones?: string | null
          registrado_nombre?: string
          registrado_por?: string | null
          temperatura?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "registros_ambientales_drogueria_id_fkey"
            columns: ["drogueria_id"]
            isOneToOne: false
            referencedRelation: "droguerias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "registros_ambientales_registrado_por_fkey"
            columns: ["registrado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      vista_cartera: {
        Row: {
          cliente_documento: string | null
          cliente_nombre: string | null
          condicion_pago_dias: number | null
          created_at: string | null
          descuento_monto: number | null
          descuento_porcentaje: number | null
          dias_restantes: number | null
          estado_pago: string | null
          estado_plazo: string | null
          fecha_vencimiento: string | null
          id: string | null
          iva_total: number | null
          metodo_pago: string | null
          monto_abonado: number | null
          numero: number | null
          orden_compra: string | null
          saldo_pendiente: number | null
          subtotal_bruto: number | null
          tipo_venta: string | null
          total_con_descuento: number | null
          total_devuelto: number | null
          total_sin_descuento: number | null
          vendedor: string | null
        }
        Relationships: []
      }
      vista_inventario_completo: {
        Row: {
          actualizado_por: string | null
          blisters: number | null
          blisters_por_caja: number | null
          cajas: number | null
          codigo: string | null
          fecha_vencimiento: string | null
          inventario_id: string | null
          laboratorio: string | null
          laboratorio_id: string | null
          lote: string | null
          margen_blister: number | null
          margen_caja: number | null
          margen_unidad: number | null
          nombre_producto: string | null
          precio_blister: number | null
          precio_caja: number | null
          precio_unidad: number | null
          principio_activo: string | null
          producto_id: string | null
          registro_invima: string | null
          seccion: string | null
          stock_minimo: number | null
          ubicacion: string | null
          unidades: number | null
          unidades_por_blister: number | null
          updated_at: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      actualizar_config_ambiental: { Args: { p_config: Json }; Returns: Json }
      actualizar_datos_fiscales_sede: {
        Args: {
          p_direccion?: string
          p_mensaje_pie?: string
          p_nit?: string
          p_prefijo_factura?: string
          p_regimen?: string
          p_resolucion_dian?: string
          p_telefono?: string
        }
        Returns: Json
      }
      anular_factura_tx: {
        Args: { p_factura_id: string; p_motivo?: string }
        Returns: Json
      }
      anular_factura_v2_tx: {
        Args: { p_factura_id: string; p_motivo?: string }
        Returns: Json
      }
      bitacora_inventario: {
        Args: { p_inventario_id: string; p_limite?: number }
        Returns: {
          accion: string
          created_at: string
          detalles: string
          id: string
          operador: string
        }[]
      }
      catalogo_sync: { Args: { p_desde?: string }; Returns: Json }
      cerrar_caja_tx: {
        Args: { p_caja_id: string; p_monto_cierre: number }
        Returns: Json
      }
      check_login_rate_limit: { Args: { p_key_hash: string }; Returns: Json }
      clear_login_rate_limit: {
        Args: { p_key_hash: string }
        Returns: undefined
      }
      consume_api_rate_limit: {
        Args: { p_api_key_id: string; p_limit?: number }
        Returns: Json
      }
      crear_factura_tx: {
        Args: {
          p_caja_sesion_id: string
          p_cliente_documento: string
          p_cliente_nombre: string
          p_condicion_pago_dias: number
          p_descuento_porcentaje: number
          p_items: Database["public"]["CompositeTypes"]["factura_item_input"][]
          p_iva_porcentaje: number
          p_metodo_pago: string
          p_orden_compra: string
          p_pago_efectivo?: number
          p_pago_tarjeta?: number
          p_pago_transferencia?: number
          p_tipo_venta: string
          p_vendedor_id: string
        }
        Returns: Json
      }
      crear_factura_v2_tx: {
        Args: {
          p_caja_sesion_id: string
          p_cliente_documento: string
          p_cliente_nombre: string
          p_condicion_pago_dias: number
          p_descuento_porcentaje: number
          p_items: Database["public"]["CompositeTypes"]["factura_item_input"][]
          p_metodo_pago: string
          p_orden_compra: string
          p_pago_efectivo?: number
          p_pago_tarjeta?: number
          p_pago_transferencia?: number
          p_tipo_venta: string
          p_total_cliente?: number
          p_vendedor_id: string
        }
        Returns: Json
      }
      dar_baja_lote_tx: {
        Args: { p_lote_id: string; p_motivo?: string }
        Returns: Json
      }
      dashboard_resumen: { Args: never; Returns: Json }
      devolver_a_proveedor_tx: {
        Args: {
          p_blisters: number
          p_cajas: number
          p_detalle?: string
          p_lote_id: string
          p_motivo: string
          p_proveedor_id: string
          p_unidades: number
        }
        Returns: Json
      }
      devolver_items_tx: {
        Args: {
          p_caja_sesion_id?: string
          p_factura_id: string
          p_items: Json
          p_metodo_reembolso?: string
          p_motivo: string
          p_reintegrar?: boolean
          p_total_cliente?: number
        }
        Returns: Json
      }
      get_current_drogueria_id: { Args: never; Returns: string }
      get_current_user_role: { Args: never; Returns: string }
      get_public_tenant_by_host: {
        Args: { p_host?: string; p_subdominio?: string }
        Returns: {
          estado: string
          fecha_vencimiento: string
          id: string
          motivo_suspension: string
          nombre: string
          subdominio: string
        }[]
      }
      pagar_compra_tx: {
        Args: {
          p_caja_sesion_id?: string
          p_compra_id: string
          p_metodo_pago?: string
        }
        Returns: Json
      }
      pedido_sugerido: {
        Args: never
        Returns: {
          codigo: string
          laboratorio: string
          nombre: string
          principio_activo: string
          producto_id: string
          stock_actual_cajas: number
          stock_minimo: number
          sugerido_cajas: number
          ventas_30d_cajas: number
        }[]
      }
      platform_tenant_metrics: {
        Args: never
        Returns: {
          cajas_abiertas: number
          clientes_count: number
          compras_count: number
          drogueria_id: string
          facturas_count: number
          productos_count: number
          ultima_factura_at: string
          volumen_facturado: number
        }[]
      }
      pos_estado_caja: { Args: { p_caja_id?: string }; Returns: Json }
      pos_precio_venta: {
        Args: { p_costo: number; p_margen: number }
        Returns: number
      }
      record_login_failure: { Args: { p_key_hash: string }; Returns: Json }
      registrar_abono_factura_tx: {
        Args: {
          p_caja_sesion_id: string
          p_factura_id: string
          p_metodo_pago?: string
          p_monto: number
          p_notas?: string
        }
        Returns: Json
      }
      registrar_compra_tx: {
        Args: {
          p_caja_sesion_id: string
          p_detalles: Database["public"]["CompositeTypes"]["compra_detalle_input"][]
          p_estado_pago: string
          p_estado_recepcion?: string
          p_metodo_pago: string
          p_numero_factura: string
          p_observaciones_recepcion?: string
          p_proveedor_id: string
          p_total: number
          p_user_id: string
        }
        Returns: Json
      }
      registrar_compra_v2_tx: {
        Args: {
          p_caja_sesion_id: string
          p_detalles: Database["public"]["CompositeTypes"]["compra_detalle_input"][]
          p_estado_pago: string
          p_estado_recepcion?: string
          p_metodo_pago: string
          p_numero_factura: string
          p_observaciones_recepcion?: string
          p_proveedor_id: string
        }
        Returns: Json
      }
      registrar_gasto_tx: {
        Args: {
          p_caja_sesion_id: string
          p_comprobante?: string
          p_concepto: string
          p_monto: number
          p_tipo: string
        }
        Returns: Json
      }
      registrar_lectura_ambiental: {
        Args: {
          p_area: string
          p_fecha?: string
          p_humedad?: number
          p_jornada: string
          p_observaciones?: string
          p_temperatura: number
        }
        Returns: Json
      }
      resolver_devolucion_proveedor_tx: {
        Args: {
          p_detalle?: string
          p_estado: string
          p_id: string
          p_nota_numero?: string
          p_nota_valor?: number
        }
        Returns: Json
      }
      serie_ingresos_gastos: {
        Args: { p_dias?: number }
        Returns: {
          fecha: string
          gastos: number
          ingresos: number
        }[]
      }
      sync_inventario_from_lotes: {
        Args: { p_inventario_id: string }
        Returns: undefined
      }
      upsert_inventario_tx: {
        Args: {
          p_blisters?: number
          p_blisters_por_caja?: number
          p_cajas?: number
          p_codigo?: string
          p_fecha_vencimiento?: string
          p_inventario_id?: string
          p_laboratorio_id?: string
          p_lote?: string
          p_margen_blister?: number
          p_margen_unidad?: number
          p_nombre?: string
          p_porcentaje_ganancia?: number
          p_precio_blister?: number
          p_precio_caja?: number
          p_precio_unidad?: number
          p_principio_activo?: string
          p_producto_id?: string
          p_registro_invima?: string
          p_seccion?: string
          p_stock_minimo?: number
          p_ubicacion?: string
          p_unidades?: number
          p_unidades_por_blister?: number
        }
        Returns: Json
      }
      upsert_inventario_v2_tx: {
        Args: {
          p_blisters?: number
          p_blisters_por_caja?: number
          p_cajas?: number
          p_codigo?: string
          p_fecha_vencimiento?: string
          p_inventario_id?: string
          p_iva_porcentaje?: number
          p_laboratorio_id?: string
          p_lote?: string
          p_margen_blister?: number
          p_margen_unidad?: number
          p_nombre?: string
          p_porcentaje_ganancia?: number
          p_precio_blister?: number
          p_precio_caja?: number
          p_precio_unidad?: number
          p_principio_activo?: string
          p_producto_id?: string
          p_registro_invima?: string
          p_requiere_formula?: boolean
          p_seccion?: string
          p_stock_minimo?: number
          p_ubicacion?: string
          p_unidades?: number
          p_unidades_por_blister?: number
        }
        Returns: Json
      }
      utilidad_movimientos: {
        Args: { p_desde: string; p_hasta: string }
        Returns: {
          cajas: number
          costo: number
          estimado: boolean
          fecha: string
          producto_id: string
          ventas: number
        }[]
      }
      utilidad_resumen: {
        Args: { p_desde: string; p_hasta: string }
        Returns: Json
      }
      ventas_por_producto: {
        Args: { p_desde: string; p_limite?: number; p_orden?: string }
        Returns: {
          cajas_equivalentes: number
          ingresos: number
          nombre: string
          producto_id: string
          unidades_equivalentes: number
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      compra_detalle_input: {
        producto_id: string | null
        cantidad: number | null
        costo_unitario: number | null
        lote: string | null
        fecha_vencimiento: string | null
      }
      factura_item_input: {
        producto_id: string | null
        cantidad_cajas: number | null
        cantidad_blisters: number | null
        cantidad_unidades: number | null
      }
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
