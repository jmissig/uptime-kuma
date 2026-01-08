const net = require("net");
const { MonitorType } = require("./monitor-type");
const { UP } = require("../../src/util");

class NutMonitorType extends MonitorType {
    name = "nut";

    /**
     * @inheritdoc
     */
    async check(monitor, heartbeat, _server) {
        const hostname = monitor.hostname?.trim();
        if (!hostname) {
            throw new Error("Hostname is required");
        }

        const upsName = monitor.nutUpsName?.trim();
        if (!upsName) {
            throw new Error("UPS name is required");
        }

        const port = Number.parseInt(monitor.port, 10) || 3493;
        const timeoutMs = (monitor.timeout ? monitor.timeout * 1000 : 5000);
        const vars = await this.listVars(hostname, port, upsName, timeoutMs);

        const statusRaw = vars["ups.status"];
        if (!statusRaw) {
            throw new Error("NUT did not return ups.status");
        }

        const statusFlags = this.parseStatusFlags(statusRaw);
        const allowedFlags = this.parseStatusList(monitor.nutUpStatuses);
        const isUp = allowedFlags.some((flag) => statusFlags.includes(flag));

        if (!isUp) {
            throw new Error(`UPS status ${statusRaw} does not include any of: ${allowedFlags.join(", ")}`);
        }

        const details = this.buildStatusDetails(statusRaw, vars);
        heartbeat.status = UP;
        heartbeat.msg = details.join("; ");
    }

    parseStatusList(raw) {
        const normalized = (raw || "OL")
            .split(/[,\s]+/)
            .map((value) => value.trim())
            .filter(Boolean)
            .map((value) => value.toUpperCase());

        return normalized.length ? normalized : [ "OL" ];
    }

    parseStatusFlags(statusRaw) {
        return statusRaw
            .split(/\s+/)
            .map((value) => value.trim())
            .filter(Boolean)
            .map((value) => value.toUpperCase());
    }

    buildStatusDetails(statusRaw, vars) {
        const details = [ `ups.status=${statusRaw}` ];
        const extraKeys = [
            "ups.model",
            "ups.serial",
            "battery.charge",
            "battery.runtime",
            "input.voltage",
            "ups.load",
        ];

        for (const key of extraKeys) {
            if (vars[key] != null) {
                details.push(`${key}=${vars[key]}`);
            }
        }

        return details;
    }

    listVars(hostname, port, upsName, timeoutMs) {
        return new Promise((resolve, reject) => {
            const socket = new net.Socket();
            let buffer = "";
            let isDone = false;
            const vars = {};

            const cleanup = () => {
                socket.removeAllListeners();
                socket.destroy();
            };

            const finish = () => {
                if (isDone) {
                    return;
                }
                isDone = true;
                clearTimeout(timeoutId);
                cleanup();
                resolve(vars);
            };

            const fail = (error) => {
                if (isDone) {
                    return;
                }
                isDone = true;
                clearTimeout(timeoutId);
                cleanup();
                reject(error);
            };

            const timeoutId = setTimeout(() => {
                fail(new Error("NUT request timed out"));
            }, timeoutMs);

            socket.setEncoding("utf8");

            socket.on("error", (error) => {
                fail(error);
            });

            socket.on("data", (chunk) => {
                buffer += chunk;
                let index;

                while ((index = buffer.indexOf("\n")) !== -1) {
                    const line = buffer.slice(0, index).replace(/\r$/, "");
                    buffer = buffer.slice(index + 1);

                    if (!line) {
                        continue;
                    }

                    if (line.startsWith("ERR")) {
                        fail(new Error(`NUT error: ${line}`));
                        return;
                    }

                    if (line.startsWith("BEGIN LIST VAR")) {
                        continue;
                    }

                    if (line.startsWith("END LIST VAR")) {
                        finish();
                        return;
                    }

                    const match = line.match(/^VAR\s+\S+\s+(\S+)\s+"(.*)"$/);
                    if (match) {
                        vars[match[1]] = match[2];
                    }
                }
            });

            socket.on("connect", () => {
                socket.write(`LIST VAR ${upsName}\n`);
            });

            socket.connect(port, hostname);
        });
    }
}

module.exports = {
    NutMonitorType,
};
