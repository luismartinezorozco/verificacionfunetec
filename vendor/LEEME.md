# Librerías incluidas

Copias sin modificar de los paquetes oficiales. `xlsx` viene de cdn.sheetjs.com (en npm solo está la versión vulnerable); las demás, de npm.

`estilos.css` se genera a partir de las clases de Tailwind que usa `index.html`. Si agregas clases nuevas, regenéralo desde la raíz del proyecto:

```bash
echo '@tailwind base;@tailwind components;@tailwind utilities;' > /tmp/in.css && npx tailwindcss@3.4.19 -i /tmp/in.css --content index.html --minify -o vendor/estilos.css
```
