// Datos tomados del juego (juego/src/world/tracks.js y la pantalla «Elige la pista» de la versión 2.1).
export const CIRCUITOS = [
  {
    id: 'sonora', nombre: 'Sonora Desert Rally', color: '#ff8a1f', dif: 1, km: 1.8,
    desc: 'Rally entre cactus y mesetas rojas. Cruza el túnel de roca del Cañón del Coyote, el puente de madera del arroyo y toma el Paso de las rocas, un atajo de arena.',
    datos: ['1.8 km', 'Dificultad ●○○', 'Asfalto · arena · madera', '2 rampas', '1 atajo'],
  },
  {
    id: 'neon', nombre: 'Neon City', color: '#b14dff', dif: 2, km: 1.8,
    desc: 'Una ciudad nocturna llena de luces de neón: entra al Túnel Láser, sube a la autopista elevada y busca el Callejón del neón para adelantar.',
    datos: ['1.8 km', 'Dificultad ●●○', 'Autopista elevada', '1 atajo'],
  },
  {
    id: 'tropical', nombre: 'Tropical Paradise', color: '#13d6a0', dif: 2, km: 1.6,
    desc: 'Playa, palmeras y agua turquesa. Pasa junto a la cascada del acantilado, atraviesa la Cueva del coral y arriésgate con el Salto de la laguna.',
    datos: ['1.6 km', 'Dificultad ●●○', 'Asfalto · arena · madera', 'Cascada y cueva', '1 atajo con rampa'],
  },
  {
    id: 'glaciar', nombre: 'Frozen Mountain', color: '#6fd0ff', dif: 3, km: 1.8,
    desc: 'El circuito más difícil: nevada, túnel de hielo y un lago congelado donde el kart patina. La Pista de los esquiadores es el atajo para valientes.',
    datos: ['1.8 km', 'Dificultad ●●●', 'Asfalto · nieve · hielo', 'Nevada', '1 atajo'],
  },
  {
    id: 'familia', nombre: 'Family World', color: '#ff4d8d', dif: 1, km: 1.7,
    desc: 'Un parque de fiesta con globos, regalos y un túnel festivo. Pasa por la Plaza del monumento y corta camino por el Jardín de la familia.',
    datos: ['1.7 km', 'Dificultad ●○○', 'Globos y regalos', 'Túnel festivo', '1 atajo'],
  },
];
