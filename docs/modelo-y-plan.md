# Modelo de riesgo y plan de prevención

## 1. Puntaje de riesgo (0 a 100)

**Riesgo = 0,35 × Amenaza + 0,35 × Vulnerabilidad física + 0,30 × Vulnerabilidad social y exposición**

Es una suma ponderada: se puede explicar casa por casa y no necesita entrenamiento. Amenaza y vivienda pesan igual, porque el daño depende de ambas; lo social pesa casi lo mismo, para que las familias con menos capacidad de responder suban en la lista. Los pesos son una decisión del equipo y conviene validarlos con expertos en gestión del riesgo.

| Componente | Variable | Peso dentro del componente |
| --- | --- | ---: |
| Amenaza | Nivel de amenaza del sitio | 45 % |
| | Distancia al cauce o a la vegetación, o pendiente del terreno | 35 % |
| | Eventos históricos de la zona y sus daños | 20 % |
| Física | Material predominante | 26 % |
| | Estado estructural | 26 % |
| | Ocupación formal o informal | 18 % |
| | Sin alcantarillado; en laderas, sin muro de contención | 15 % |
| | Eventos previos en la vivienda | 15 % |
| Social | Grupo SISBÉN | 35 % |
| | Menores de 5, adultos mayores y personas con discapacidad | 25 % |
| | Tenencia de la vivienda | 20 % |
| | Número de personas (exposición) | 20 % |

Los valores de cada categoría están en `services/data-processing/app/risk_analysis.py`. Un dato vacío se trata como «Sin dato», con un valor intermedio (0,65 en material y estado): ni se ignora ni se supone lo peor.

| Nivel | Puntaje | Inmuebles |
| --- | --- | ---: |
| Crítico | 75 o más | 78 |
| Alto | 55 a 74,99 | 515 |
| Medio | 35 a 54,99 | 305 |
| Bajo | menos de 35 | 12 |

Hay muchas viviendas en nivel alto porque el sample solo incluye inmuebles que ya están en zona de amenaza.

**¿Cambia mucho el resultado con otra fórmula?** Lo probamos multiplicando, como sugiere el reto: Amenaza × (Vulnerabilidad física + Vulnerabilidad social y exposición). **69 de las 78 viviendas críticas siguen entre las 78 primeras**, así que la prioridad no depende solo de haber elegido una suma.

Resultados por inmueble: `entregables/resultados_riesgo.csv`.

## 2. Medida de cada inmueble

Se aplica la primera regla que se cumple:

1. **Reubicar:** riesgo crítico, amenaza alta, mal estado y material frágil (34).
2. **Mitigar:** los demás críticos y altos (559).
3. **Vigilar:** ocupación informal, o construcción nueva sin visita (53).
4. **Comunicar:** el resto (264).

## 3. Orden de las zonas

Una zona es crítica si al menos el 10 % de sus inmuebles es crítico; alta, si es al menos el 5 %; media, si al menos el 25 % es crítico o alto. Dentro de cada nivel va primero la que tiene más menores de 5, adultos mayores y personas con discapacidad en viviendas críticas.

La medida principal de cada zona es la que les toca a más viviendas: **mitigar en 12 zonas y comunicar en las 2 de incendio**. La obra depende de la amenaza: limpiar el cauce en inundación, muros y drenajes en laderas, y franja cortafuego en incendio.

## 4. Meta de reducción

Se vuelve a calcular el puntaje suponiendo ejecutada cada medida. Reubicar deja la exposición en cero. Mitigar deja la vivienda en buen estado y con alcantarillado; en laderas (con muro) e incendio también baja un nivel la amenaza. **Es una estimación, no un resultado medido.**

| Escenario | Críticos | Bajan de nivel | Costo estimado |
| --- | ---: | ---: | ---: |
| Hoy | 78 | – | – |
| **Plan propuesto** | **2** | **313 inmuebles, 1.623 personas** | $30.624 millones |
| Plan propuesto y además canalizar los cauces | 0 | 425 inmuebles, 2.250 personas | $283.366 millones |
| Reubicar las 593 viviendas críticas y altas | 0 | 593 inmuebles, 3.202 personas | $80.055 millones |

Hoy viven 510 personas en inmuebles críticos: entre ellas hay 101 menores de 5 años, 63 adultos mayores y 11 personas con discapacidad (una persona puede estar en más de un grupo).

En el plan propuesto se supone que limpiar el cauce no baja la amenaza. Los precios son los ficticios de `costos_referencia.csv`; las cantidades de obra en ladera e incendio son supuestos del equipo (`services/data-processing/app/plan_costs.py`).

Plan completo por zona: `entregables/plan_prevencion.csv`.
