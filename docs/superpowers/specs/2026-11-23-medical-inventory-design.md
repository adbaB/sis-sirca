# Especificación de Diseño: Inventario Médico (Medicamentos y Materiales Médicos)

- **Fecha**: 2026-11-23
- **Estado**: Aprobado (Fase 1 en implementación)
- **Repositorios / Módulos**:
  - Backend (`sis-sirca`, rama `eventuality-emergency`): `src/inventory`, `src/database/migrations`
  - Frontend (`sirca-front-app`, rama `add-eventualities`): `app/dashboard/inventario`, `components/dashboard/inventory`, `hooks/useInventory.ts`, `lib/types.ts`

---

## 1. Contexto y Objetivos

SIRCA requiere un módulo integral de **Inventario de Medicamentos y Materiales Médicos** capaz de:
1. Centralizar el catálogo de insumos médicos con sus especificaciones técnicas diferenciadas (`MEDICAMENTO` vs `MATERIAL_MEDICO`).
2. Evitar la proliferación de productos duplicados por cambios de **marca comercial/laboratorio** o diferencias de **gramaje/concentración/calibre** mediante un modelo de **3 niveles**.
3. Soportar medicamentos con **principios activos simples o combinados** (ej. *Amoxicilina + Ácido Clavulánico*) con detección de duplicados independiente del orden de captura y desglose de concentración por componente.
4. Soportar **Código Alternativo de otra clínica** (`alternative_code`) por variante para futura homologación automática con hojas de consumo y facturación externa.
5. Controlar existencias por **Lotes y Vencimientos** con despacho automático **FEFO** (*First Expired, First Out*) y un **Kardex** auditable de entradas y salidas.

---

## 2. Hoja de Ruta en 3 Fases Conectadas

```mermaid
flowchart LR
    subgraph F1 ["Fase 1: Core de Inventario"]
        A1["Catálogo Maestro (Nivel 1)"]
        A2["Variantes / Gramajes + Cód. Alternativo (Nivel 2)"]
        A3["Lotes / Marcas Comerciales + FEFO + Kardex (Nivel 3)"]
    end

    subgraph F2 ["Fase 2: Récipe APS y Panel de Enfermería"]
        B1["Médico prescribe tratamiento vinculado a Variante"]
        B2["Panel de Enfermería prepara aplicación"]
        B3["Enfermera agrega Materiales Médicos usados<br/>Descuento FEFO (Medicamento + Material)"]
    end

    subgraph F3 ["Fase 3: Emergencias, Hospitalización y OCR"]
        C1["Match automático en OCR por Código Alternativo / Nombre"]
        C2["Descuento/conciliación en Hojas de Consumo"]
    end

    F1 --> F2 --> F3
```

---

## 3. Arquitectura de Datos en 3 Niveles (PostgreSQL)

### 3.1. `inventory_categories`
Categorías clasificadas por `type_scope` (`MEDICAMENTO` | `MATERIAL_MEDICO` | `AMBOS`), con `code` único entre registros activos (`WHERE "deleted_at" IS NULL`).

### 3.2. Nivel 1 — `inventory_products` (Producto Maestro)
Representa el concepto clínico único del medicamento o material médico:
- `code` (único activo), `name`, `product_type` (`MEDICAMENTO` | `MATERIAL_MEDICO`), `category_id`.
- **Principios Activos Combinados**:
  - `active_ingredients` (`text[]`): lista ordenada de principios activos limpios (ej. `['Amoxicilina', 'Ácido Clavulánico']`).
  - `normalized_ingredients_key` (`varchar(500)`, indexado): clave canónica generada ordenando alfabéticamente cada componente normalizado en mayúsculas sin diacríticos (ej. `'ACIDO CLAVULANICO|AMOXICILINA'`). Permite detectar combinaciones equivalentes aunque se ingresen en distinto orden.
- **Reglas generales**: `requires_prescription`, `is_sterile`, `is_disposable`, `is_covered_by_policy`, `description`, `is_active`.

### 3.3. Nivel 2 — `inventory_product_variants` (Variantes / Presentaciones / Calibres)
Agrupa bajo un mismo Producto Maestro las distintas presentaciones, gramajes o calibres:
- Identificación y homologación: `sku` (único activo), `alternative_code` (indexado, código único de otra clínica), `barcode` (indexado), `sanitary_registry`.
- Especificaciones de Medicamento:
  - `concentration` (`varchar(150)`): etiqueta consolidada (ej. `'875 mg / 125 mg'`).
  - `ingredient_concentrations` (`jsonb`): arreglo `Array<{ ingredient: string; amount: string }>` para detallar el gramaje de cada principio activo combinado.
  - `presentation` (`Tableta`, `Cápsula`, `Ampolla`, `Jarabe`, `Suspensión`, `Frasco Ampolla`, etc.).
  - `administration_route` (`Oral`, `Intravenosa (IV)`, `Intramuscular (IM)`, `Subcutánea`, `Tópica`, etc.).
- Especificaciones de Material Médico:
  - `size_or_gauge` (`18G`, `21G`, `5 ml`, `3-0`, etc.).
- Almacén, precios y existencias:
  - `unit_of_measure`, `storage_location`, `unit_cost` (`numeric(12,2)`), `sale_price` (`numeric(12,2)`, nullable — usa `DEFAULT_SERVICE_PRICE_FACTOR` cuando no tiene sobrescritura manual), `current_stock` (`numeric(12,3)`), `min_stock`, `max_stock`.

### 3.4. Nivel 3 — `inventory_batches` (Lotes con Marca Comercial) e `inventory_movements` (Kardex)
- **Marca Comercial y Laboratorio en el Lote (`inventory_batches`)**:
  - Al registrar una compra o lote inicial sobre una variante se capturan `commercial_brand` (ej. *Augmentin*, *Atamel*), `manufacturer` (ej. *Pfizer*, *Calox*), `batch_number`, `expiration_date`, `initial_quantity`, `available_quantity`, `unit_cost`, `supplier_name`, `invoice_reference` y `status` (`ACTIVE` | `DEPLETED` | `EXPIRED` | `QUARANTINE`).
  - Esto evita duplicar productos cuando cambia la marca comercial o proveedor en nuevas compras.
- **Despacho FEFO (`allocateFefoBatches`)**:
  - Las salidas sin `batchId` explícito consumen primero los lotes `ACTIVE` con `available_quantity > 0` ordenados por `expiration_date ASC NULLS LAST` y luego `created_at ASC`.
- **Kardex Auditable (`inventory_movements`)**:
  - Registra cada entrada, salida o ajuste con `movement_type`, `quantity`, `stock_before`, `stock_after`, `unit_cost`, `batch_id`, `eventuality_id` (listo para Fases 2 y 3), `performed_by_user_id` y `reason_or_notes`.

---

## 4. Seguridad, Permisos y Estándares

- Permisos añadidos en migración: `read:inventory`, `create:inventory`, `update:inventory`, `delete:inventory`, `manage:inventory-stock` (asignados automáticamente al rol `admin`; lectura habilitada también para perfiles clínicos/planes existentes según endpoint).
- Todas las operaciones de escritura multi-tabla usan `@Transactional()` con `resolveQueryRunner(undefined, this.dataSource)`.
- Parámetros `:id` validados con `ParseUUIDPipe`.
- Cero uso de `any` y cero propagación `...dto` en entidades.
