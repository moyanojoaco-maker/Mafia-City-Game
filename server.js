const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const salas = {};

function generarCodigoSala() {
    const caracteres = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let codigo = '';
    for (let i = 0; i < 4; i++) {
        codigo += caracteres.charAt(Math.floor(Math.random() * caracteres.length));
    }
    return codigo;
}

io.on('connection', (socket) => {
    socket.on('crear-sala', (datos) => {
        const codigo = generarCodigoSala();
        salas[codigo] = {
            diosId: socket.id,
            diosNombre: datos.nombre,
            fase: 'noche',
            jugadores: [],
            accionesNoche: [],
            enamorados: [],
            secta: []
        };
        socket.join(codigo);
        socket.idSala = codigo;
        socket.esDios = true;
        socket.emit('sala-creada', { codigo: codigo });
    });

    socket.on('unirse-sala', (datos) => {
        const codigo = datos.codigo.toUpperCase().trim();
        if (!salas[codigo]) {
            return socket.emit('error-sistema', 'La sala no existe.');
        }
        
        const jugadorExistente = salas[codigo].jugadores.find(j => j.nombre.toLowerCase() === datos.nombre.toLowerCase());
        if (jugadorExistente) {
            return socket.emit('error-sistema', 'Ese nombre ya está en uso en esta sala.');
        }

        const nuevoJugador = {
            id: socket.id,
            nombre: datos.nombre,
            rol: datos.rol
        };

        salas[codigo].jugadores.push(nuevoJugador);
        socket.join(codigo);
        socket.idSala = codigo;
        socket.esDios = false;
        socket.miNombre = datos.nombre;
        socket.miRol = datos.rol;

        socket.emit('union-exitosa', {
            fase: salas[codigo].fase,
            jugadoresActivos: salas[codigo].jugadores.map(j => j.nombre)
        });

        io.to(codigo).emit('actualizar-lista-jugadores', salas[codigo].jugadores.map(j => j.nombre));
    });

    socket.on('cambiar-fase', (nuevaFase) => {
        const codigo = socket.idSala;
        if (!codigo || !socket.esDios || !salas[codigo]) return;

        salas[codigo].fase = nuevaFase;
        io.to(codigo).emit('fase-cambiada', nuevaFase);

        if (nuevaFase === 'dia') {
            socket.emit('resumen-noche', salas[codigo].accionesNoche);
            salas[codigo].accionesNoche = [];
        }
    });

    socket.on('enviar-accion', (datos) => {
        const codigo = socket.idSala;
        if (!codigo || !salas[codigo]) return;

        if (salas[codigo].fase !== 'noche') {
            return socket.emit('error-sistema', 'Solo puedes actuar durante la noche.');
        }

        const accion = {
            id: Math.random().toString(36).substr(2, 9),
            remitente: socket.miNombre,
            rol: socket.miRol,
            texto: datos.texto
        };

        salas[codigo].accionesNoche.push(accion);

        const diosId = salas[codigo].diosId;
        if (diosId) {
            io.to(diosId).emit('accion-recibida', accion);
        }
    });

    socket.on('chat-faccion', (texto) => {
        const codigo = socket.idSala;
        if (!codigo || !salas[codigo]) return;

        if (socket.miRol === 'mafia' || socket.miRol === 'policia') {
            io.to(codigo).emit('msg-faccion-recibido', {
                rol: socket.miRol,
                remitente: socket.miNombre,
                texto: texto
            });
        }
    });

    socket.on('vincular-enamorados', (datos) => {
        const codigo = socket.idSala;
        if (!codigo || !salas[codigo]) return;

        salas[codigo].enamorados = [datos.p1, datos.p2];
        
        salas[codigo].jugadores.forEach(j => {
            if (j.nombre === datos.p1 || j.nombre === datos.p2) {
                io.to(j.id).emit('activar-chat-enamorados', { pareja: [datos.p1, datos.p2] });
            }
        });
    });

    socket.on('chat-enamorados', (texto) => {
        const codigo = socket.idSala;
        if (!codigo || !salas[codigo]) return;

        salas[codigo].jugadores.forEach(j => {
            if (salas[codigo].enamorados.includes(j.nombre)) {
                io.to(j.id).emit('msg-enamorados-recibido', {
                    remitente: socket.miNombre,
                    texto: texto
                });
            }
        });
    });

    socket.on('reclutar-secta', (datos) => {
        const codigo = socket.idSala;
        if (!codigo || !salas[codigo]) return;

        if (!salas[codigo].secta.includes(socket.miNombre)) {
            salas[codigo].secta.push(socket.miNombre);
        }

        if (!salas[codigo].secta.includes(datos.objetivo)) {
            salas[codigo].secta.push(datos.objetivo);
        }

        salas[codigo].jugadores.forEach(j => {
            if (salas[codigo].secta.includes(j.nombre)) {
                io.to(j.id).emit('activar-chat-secta');
            }
        });
    });

    socket.on('chat-secta', (texto) => {
        const codigo = socket.idSala;
        if (!codigo || !salas[codigo]) return;

        salas[codigo].jugadores.forEach(j => {
            if (salas[codigo].secta.includes(j.nombre)) {
                io.to(j.id).emit('msg-secta-recibido', {
                    remitente: socket.miNombre,
                    texto: texto
                });
            }
        });
    });

    socket.on('responder-policia', (datos) => {
        const codigo = socket.idSala;
        if (!codigo || !salas[codigo]) return;

        salas[codigo].jugadores.forEach(j => {
            if (j.rol === 'policia') {
                io.to(j.id).emit('respuesta-dios-policia', { resultado: datos.resultado });
            }
        });
    });

    socket.on('disconnect', () => {
        const codigo = socket.idSala;
        if (!codigo || !salas[codigo]) return;

        if (socket.esDios) {
            io.to(codigo).emit('error-sistema', 'El Dios de la sala se ha desconectado. La partida finalizó.');
            delete salas[codigo];
        } else {
            salas[codigo].jugadores = salas[codigo].jugadores.filter(j => j.id !== socket.id);
            io.to(codigo).emit('actualizar-lista-jugadores', salas[codigo].jugadores.map(j => j.nombre));
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Servidor en puerto ${PORT}`));
