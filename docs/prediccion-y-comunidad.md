# Predicción, comunidad y emergencias

**La inteligencia trabaja antes de la emergencia. Durante la emergencia, trabaja la comunidad.**

## 1. Predicción (pestaña «Datos» y orden «Por predicción» del plan)

Estima la probabilidad de que ocurra al menos un evento en cada zona en los próximos **90 días**. No anuncia una fecha.

1. **Frecuencia:** cuántos días con eventos ha tenido la zona desde 2015. Como son pocos por zona, se mezcla con el promedio de todas.
2. **Época del año:** si los eventos de ese tipo suelen ocurrir en los meses que vienen.
3. **Probabilidad:** `1 − e^(−frecuencia × época × 90/365,25)`.

**Orden de las zonas:** de mayor a menor `puntaje = probabilidad × personas en casas de riesgo alto o crítico`. Por eso una zona con menos porcentaje, pero más gente, puede ir primero.

**Comprobación:** se repite el cálculo cada mes desde 2019, sin ver el futuro. En 1.302 comparaciones estimó 17,3 % y ocurrió 17,8 %. Eso indica que el porcentaje es realista en promedio, no que acierte zona por zona.

**Límites:** hay entre 4 y 14 eventos por zona y los datos son sintéticos. Sirve para decidir dónde prepararse primero. No cambia el puntaje de riesgo.

Código: `services/data-processing/app/predictive_model.py`.

## 2. Comunidad (equipo y campo)

| Elemento | Cómo funciona |
| :--- | :--- |
| Punto de encuentro | **Ficticio.** Un lugar cercano a la zona, a 250 m o más de toda amenaza y cauce |
| Camino | **Ficticio.** Del borde de la zona al punto, sin cruzar cauces ni zonas de amenaza. No sigue calles reales |
| Señales | 2 toques de silbato: alistarse. 3 toques: salir |
| Casas centinela | **De ejemplo.** Una principal y una suplente por cada 20 casas con puntaje de 65 o más. La familia debe aceptar |
| Voluntarios | La familia se inscribe o se retira en «Mi casa». El equipo ve las casas; campo, solo el número |
| Ficha | Se imprime por zona; la de la familia también trae estos pasos |

**Código por SMS o radio:** `GW <zona> <AMARILLO|ROJO> <OK|BLOQUEADA>`, por ejemplo `GW ZI-04 ROJO OK`. El equipo o campo lo escribe en la página, que no recibe SMS por sí sola. Una zona sin noticias sale «Sin confirmar», nunca segura.

## 3. Botón de emergencia (público y familia)

1. Se pulsa «Emergencia» y luego «Alertar a mi zona». La familia solo puede alertar la suya; el público la elige o usa su ubicación, que no se guarda ni se envía.
2. En unos 8 segundos, todos ven el aviso «Sin confirmar», la animación en esa zona y el camino al punto de encuentro.
3. Se muestra cuántos hogares que aceptaron avisos recibirían un SMS. **No se envía ninguno.**
4. La cierra el equipo o campo, o vence a los 30 minutos. Máximo 10 alertas nuevas por conexión cada 10 minutos.

No reemplaza al 123.

## 4. Agregar familias (equipo, en «Casas»)

- **Casa del mapa:** se escribe su código y se obtiene la clave de la familia.
- **Casa nueva:** se marca en el mapa y se escribe el barrio. Recibe el código siguiente (el primero es `INM-00911`) y toma la zona más cercana, si está a unos 2 km o menos. Sale «Por evaluar», porque no hay datos para calcular su puntaje.

Las claves son distintas en cada computador, porque salen de un secreto guardado en `GEOWARN_DB`.

## 5. Antes de usarlo en la realidad

- Comprobar en terreno los puntos de encuentro y los caminos, con Gestión del Riesgo.
- Confirmar las alertas con una persona antes de avisar a los hogares.
- Contratar el envío de SMS y cambiar las cuentas de demostración.
