var http = require('http'),
	io = require('socket.io'),
	url = require('url'),
	querystring = require('querystring'),
	node_static = require('node-static');

var Client = require('mysql').Client,
    mysql = new Client();

mysql.user = 'root';
mysql.password = '';
mysql.database = 'error';
mysql.connect();

var clients = {};
var static_files = new node_static.Server('../public');

// Environment configuration - reads from NODE_ENV, defaults to 'development'
var ENVIRONMENT = process.env.NODE_ENV || 'development';

/**
 * Send a JSON error response with the current environment included.
 * Use this function for all API error responses.
 *
 * @param {http.ServerResponse} res - The response object
 * @param {number} statusCode - HTTP status code (e.g., 400, 404, 500)
 * @param {string} message - Error message
 * @param {object} [additionalData] - Optional additional error data
 */
function sendErrorResponse(res, statusCode, message, additionalData) {
    var errorResponse = {
        error: true,
        message: message,
        environment: ENVIRONMENT
    };

    if (additionalData) {
        for (var key in additionalData) {
            if (additionalData.hasOwnProperty(key)) {
                errorResponse[key] = additionalData[key];
            }
        }
    }

    res.writeHead(statusCode, {'Content-Type': 'application/json'});
    res.end(JSON.stringify(errorResponse));
}

/**
 * Create a JSON error object with the current environment included.
 * Use this for WebSocket error responses or other non-HTTP contexts.
 *
 * @param {string} message - Error message
 * @param {object} [additionalData] - Optional additional error data
 * @returns {string} JSON string of the error object
 */
function createErrorPayload(message, additionalData) {
    var errorResponse = {
        error: true,
        message: message,
        environment: ENVIRONMENT
    };

    if (additionalData) {
        for (var key in additionalData) {
            if (additionalData.hasOwnProperty(key)) {
                errorResponse[key] = additionalData[key];
            }
        }
    }

    return JSON.stringify(errorResponse);
}

var server = http.createServer(function(req, res) {
    console.log('HTTP request: ' + req.url);
    console.log(req);
    switch(url.parse(req.url).pathname) {
        case '/track':
            save(req, res);
            break;
        default:
            console.log("Serving static files..")
            static_files.serve(req, res, function(err, result) {
                if (err) {
                    console.log('Static file error: ' + err.message);
                    sendErrorResponse(res, err.status || 500, err.message);
                }
            });
            break;
    }
});

server.listen(8080, "0.0.0.0");

function save(req, res) {
    var params = querystring.parse(url.parse(req.url).query),
        json = JSON.stringify(params),
        now = new Date(),
        agent = req.headers['user-agent'];

    console.log('params!')
    console.log(params);

    // Validate required parameters
    if (!params.m) {
        return sendErrorResponse(res, 400, 'Missing required parameter: message (m)');
    }

    for (var id in clients) {
        clients[id].send(json);
    }

    mysql.query('INSERT INTO record (token, message, url, file, line, trace, agent, created) VALUE (?, ?, ?, ?, ?, ?, ?, ?)',
                ['1', params.m, params.u, params.f, params.l, params.s, agent, formatDate(now)],
                function(err, result) {
                    if (err) {
                        console.log('Database error: ' + err.message);
                        return sendErrorResponse(res, 500, 'Failed to save error record', { code: err.code });
                    }
                    res.writeHead(200, {'Content-Type': 'text/plain'});
                    res.end('saved\n');
                });
}

var socket = io.listen(server);
socket.on('connection', function(client) {
    console.log('New connection: ' + client.sessionId);
    client.on('disconnect', function() {
        console.log('Lost connection: ' + client.sessionId);
        delete clients[client.sessionId];
    });
    clients[client.sessionId] = client;
    mysql.query('SELECT * FROM record LIMIT 30', function(err, result) {
        if (err) {
            console.log('Database error: ' + err.message);
            client.send(createErrorPayload('Failed to fetch records', { code: err.code }));
            return;
        }
        console.log('Fetched ' + result.length + ' records');
        client.send(JSON.stringify(result));
    });
});


function formatDate(date1) {
    return date1.getFullYear() + '-' +
        (date1.getMonth() < 9 ? '0' : '') + (date1.getMonth()+1) + '-' +
        (date1.getDate() < 10 ? '0' : '') + date1.getDate();
}
/* m - message
 * l - line
 * f - file
 * s - stacktrace 
 */

/*
CREATE TABLE `record` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `token` varchar(255) DEFAULT NULL,
  `message` text NOT NULL,
  `url` text DEFAULT NULL,
  `file` text DEFAULT NULL,
  `line` int(11) DEFAULT NULL,
  `trace` text DEFAULT NULL,
  `agent` text DEFAULT NULL,
  `created` datetime NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=1 DEFAULT CHARSET=utf8
*/