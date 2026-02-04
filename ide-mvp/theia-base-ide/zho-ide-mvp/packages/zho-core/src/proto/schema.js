/*eslint-disable block-scoped-var, id-length, no-control-regex, no-magic-numbers, no-prototype-builtins, no-redeclare, no-shadow, no-var, sort-vars*/
import * as $protobuf from "protobufjs/minimal";

// Common aliases
const $Reader = $protobuf.Reader, $Writer = $protobuf.Writer, $util = $protobuf.util;

// Exported root namespace
const $root = $protobuf.roots["default"] || ($protobuf.roots["default"] = {});

export const zho = $root.zho = (() => {

    /**
     * Namespace zho.
     * @exports zho
     * @namespace
     */
    const zho = {};

    zho.Heartbeat = (function() {

        /**
         * Properties of a Heartbeat.
         * @memberof zho
         * @interface IHeartbeat
         * @property {string|null} [nodeId] Heartbeat nodeId
         * @property {number|Long|null} [timestamp] Heartbeat timestamp
         */

        /**
         * Constructs a new Heartbeat.
         * @memberof zho
         * @classdesc Represents a Heartbeat.
         * @implements IHeartbeat
         * @constructor
         * @param {zho.IHeartbeat=} [properties] Properties to set
         */
        function Heartbeat(properties) {
            if (properties)
                for (let keys = Object.keys(properties), i = 0; i < keys.length; ++i)
                    if (properties[keys[i]] != null)
                        this[keys[i]] = properties[keys[i]];
        }

        /**
         * Heartbeat nodeId.
         * @member {string} nodeId
         * @memberof zho.Heartbeat
         * @instance
         */
        Heartbeat.prototype.nodeId = "";

        /**
         * Heartbeat timestamp.
         * @member {number|Long} timestamp
         * @memberof zho.Heartbeat
         * @instance
         */
        Heartbeat.prototype.timestamp = $util.Long ? $util.Long.fromBits(0,0,false) : 0;

        /**
         * Creates a new Heartbeat instance using the specified properties.
         * @function create
         * @memberof zho.Heartbeat
         * @static
         * @param {zho.IHeartbeat=} [properties] Properties to set
         * @returns {zho.Heartbeat} Heartbeat instance
         */
        Heartbeat.create = function create(properties) {
            return new Heartbeat(properties);
        };

        /**
         * Encodes the specified Heartbeat message. Does not implicitly {@link zho.Heartbeat.verify|verify} messages.
         * @function encode
         * @memberof zho.Heartbeat
         * @static
         * @param {zho.IHeartbeat} message Heartbeat message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        Heartbeat.encode = function encode(message, writer) {
            if (!writer)
                writer = $Writer.create();
            if (message.nodeId != null && Object.hasOwnProperty.call(message, "nodeId"))
                writer.uint32(/* id 1, wireType 2 =*/10).string(message.nodeId);
            if (message.timestamp != null && Object.hasOwnProperty.call(message, "timestamp"))
                writer.uint32(/* id 2, wireType 0 =*/16).int64(message.timestamp);
            return writer;
        };

        /**
         * Encodes the specified Heartbeat message, length delimited. Does not implicitly {@link zho.Heartbeat.verify|verify} messages.
         * @function encodeDelimited
         * @memberof zho.Heartbeat
         * @static
         * @param {zho.IHeartbeat} message Heartbeat message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        Heartbeat.encodeDelimited = function encodeDelimited(message, writer) {
            return this.encode(message, writer).ldelim();
        };

        /**
         * Decodes a Heartbeat message from the specified reader or buffer.
         * @function decode
         * @memberof zho.Heartbeat
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @param {number} [length] Message length if known beforehand
         * @returns {zho.Heartbeat} Heartbeat
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        Heartbeat.decode = function decode(reader, length, error) {
            if (!(reader instanceof $Reader))
                reader = $Reader.create(reader);
            let end = length === undefined ? reader.len : reader.pos + length, message = new $root.zho.Heartbeat();
            while (reader.pos < end) {
                let tag = reader.uint32();
                if (tag === error)
                    break;
                switch (tag >>> 3) {
                case 1: {
                        message.nodeId = reader.string();
                        break;
                    }
                case 2: {
                        message.timestamp = reader.int64();
                        break;
                    }
                default:
                    reader.skipType(tag & 7);
                    break;
                }
            }
            return message;
        };

        /**
         * Decodes a Heartbeat message from the specified reader or buffer, length delimited.
         * @function decodeDelimited
         * @memberof zho.Heartbeat
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @returns {zho.Heartbeat} Heartbeat
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        Heartbeat.decodeDelimited = function decodeDelimited(reader) {
            if (!(reader instanceof $Reader))
                reader = new $Reader(reader);
            return this.decode(reader, reader.uint32());
        };

        /**
         * Verifies a Heartbeat message.
         * @function verify
         * @memberof zho.Heartbeat
         * @static
         * @param {Object.<string,*>} message Plain object to verify
         * @returns {string|null} `null` if valid, otherwise the reason why it is not
         */
        Heartbeat.verify = function verify(message) {
            if (typeof message !== "object" || message === null)
                return "object expected";
            if (message.nodeId != null && message.hasOwnProperty("nodeId"))
                if (!$util.isString(message.nodeId))
                    return "nodeId: string expected";
            if (message.timestamp != null && message.hasOwnProperty("timestamp"))
                if (!$util.isInteger(message.timestamp) && !(message.timestamp && $util.isInteger(message.timestamp.low) && $util.isInteger(message.timestamp.high)))
                    return "timestamp: integer|Long expected";
            return null;
        };

        /**
         * Creates a Heartbeat message from a plain object. Also converts values to their respective internal types.
         * @function fromObject
         * @memberof zho.Heartbeat
         * @static
         * @param {Object.<string,*>} object Plain object
         * @returns {zho.Heartbeat} Heartbeat
         */
        Heartbeat.fromObject = function fromObject(object) {
            if (object instanceof $root.zho.Heartbeat)
                return object;
            let message = new $root.zho.Heartbeat();
            if (object.nodeId != null)
                message.nodeId = String(object.nodeId);
            if (object.timestamp != null)
                if ($util.Long)
                    (message.timestamp = $util.Long.fromValue(object.timestamp)).unsigned = false;
                else if (typeof object.timestamp === "string")
                    message.timestamp = parseInt(object.timestamp, 10);
                else if (typeof object.timestamp === "number")
                    message.timestamp = object.timestamp;
                else if (typeof object.timestamp === "object")
                    message.timestamp = new $util.LongBits(object.timestamp.low >>> 0, object.timestamp.high >>> 0).toNumber();
            return message;
        };

        /**
         * Creates a plain object from a Heartbeat message. Also converts values to other types if specified.
         * @function toObject
         * @memberof zho.Heartbeat
         * @static
         * @param {zho.Heartbeat} message Heartbeat
         * @param {$protobuf.IConversionOptions} [options] Conversion options
         * @returns {Object.<string,*>} Plain object
         */
        Heartbeat.toObject = function toObject(message, options) {
            if (!options)
                options = {};
            let object = {};
            if (options.defaults) {
                object.nodeId = "";
                if ($util.Long) {
                    let long = new $util.Long(0, 0, false);
                    object.timestamp = options.longs === String ? long.toString() : options.longs === Number ? long.toNumber() : long;
                } else
                    object.timestamp = options.longs === String ? "0" : 0;
            }
            if (message.nodeId != null && message.hasOwnProperty("nodeId"))
                object.nodeId = message.nodeId;
            if (message.timestamp != null && message.hasOwnProperty("timestamp"))
                if (typeof message.timestamp === "number")
                    object.timestamp = options.longs === String ? String(message.timestamp) : message.timestamp;
                else
                    object.timestamp = options.longs === String ? $util.Long.prototype.toString.call(message.timestamp) : options.longs === Number ? new $util.LongBits(message.timestamp.low >>> 0, message.timestamp.high >>> 0).toNumber() : message.timestamp;
            return object;
        };

        /**
         * Converts this Heartbeat to JSON.
         * @function toJSON
         * @memberof zho.Heartbeat
         * @instance
         * @returns {Object.<string,*>} JSON object
         */
        Heartbeat.prototype.toJSON = function toJSON() {
            return this.constructor.toObject(this, $protobuf.util.toJSONOptions);
        };

        /**
         * Gets the default type url for Heartbeat
         * @function getTypeUrl
         * @memberof zho.Heartbeat
         * @static
         * @param {string} [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns {string} The default type url
         */
        Heartbeat.getTypeUrl = function getTypeUrl(typeUrlPrefix) {
            if (typeUrlPrefix === undefined) {
                typeUrlPrefix = "type.googleapis.com";
            }
            return typeUrlPrefix + "/zho.Heartbeat";
        };

        return Heartbeat;
    })();

    zho.NodeStatus = (function() {

        /**
         * Properties of a NodeStatus.
         * @memberof zho
         * @interface INodeStatus
         * @property {string|null} [nodeId] NodeStatus nodeId
         * @property {string|null} [nodeType] NodeStatus nodeType
         * @property {boolean|null} [online] NodeStatus online
         * @property {number|Long|null} [lastHeartbeat] NodeStatus lastHeartbeat
         * @property {Array.<string>|null} [capabilities] NodeStatus capabilities
         */

        /**
         * Constructs a new NodeStatus.
         * @memberof zho
         * @classdesc Represents a NodeStatus.
         * @implements INodeStatus
         * @constructor
         * @param {zho.INodeStatus=} [properties] Properties to set
         */
        function NodeStatus(properties) {
            this.capabilities = [];
            if (properties)
                for (let keys = Object.keys(properties), i = 0; i < keys.length; ++i)
                    if (properties[keys[i]] != null)
                        this[keys[i]] = properties[keys[i]];
        }

        /**
         * NodeStatus nodeId.
         * @member {string} nodeId
         * @memberof zho.NodeStatus
         * @instance
         */
        NodeStatus.prototype.nodeId = "";

        /**
         * NodeStatus nodeType.
         * @member {string} nodeType
         * @memberof zho.NodeStatus
         * @instance
         */
        NodeStatus.prototype.nodeType = "";

        /**
         * NodeStatus online.
         * @member {boolean} online
         * @memberof zho.NodeStatus
         * @instance
         */
        NodeStatus.prototype.online = false;

        /**
         * NodeStatus lastHeartbeat.
         * @member {number|Long} lastHeartbeat
         * @memberof zho.NodeStatus
         * @instance
         */
        NodeStatus.prototype.lastHeartbeat = $util.Long ? $util.Long.fromBits(0,0,false) : 0;

        /**
         * NodeStatus capabilities.
         * @member {Array.<string>} capabilities
         * @memberof zho.NodeStatus
         * @instance
         */
        NodeStatus.prototype.capabilities = $util.emptyArray;

        /**
         * Creates a new NodeStatus instance using the specified properties.
         * @function create
         * @memberof zho.NodeStatus
         * @static
         * @param {zho.INodeStatus=} [properties] Properties to set
         * @returns {zho.NodeStatus} NodeStatus instance
         */
        NodeStatus.create = function create(properties) {
            return new NodeStatus(properties);
        };

        /**
         * Encodes the specified NodeStatus message. Does not implicitly {@link zho.NodeStatus.verify|verify} messages.
         * @function encode
         * @memberof zho.NodeStatus
         * @static
         * @param {zho.INodeStatus} message NodeStatus message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        NodeStatus.encode = function encode(message, writer) {
            if (!writer)
                writer = $Writer.create();
            if (message.nodeId != null && Object.hasOwnProperty.call(message, "nodeId"))
                writer.uint32(/* id 1, wireType 2 =*/10).string(message.nodeId);
            if (message.nodeType != null && Object.hasOwnProperty.call(message, "nodeType"))
                writer.uint32(/* id 2, wireType 2 =*/18).string(message.nodeType);
            if (message.online != null && Object.hasOwnProperty.call(message, "online"))
                writer.uint32(/* id 3, wireType 0 =*/24).bool(message.online);
            if (message.lastHeartbeat != null && Object.hasOwnProperty.call(message, "lastHeartbeat"))
                writer.uint32(/* id 4, wireType 0 =*/32).int64(message.lastHeartbeat);
            if (message.capabilities != null && message.capabilities.length)
                for (let i = 0; i < message.capabilities.length; ++i)
                    writer.uint32(/* id 5, wireType 2 =*/42).string(message.capabilities[i]);
            return writer;
        };

        /**
         * Encodes the specified NodeStatus message, length delimited. Does not implicitly {@link zho.NodeStatus.verify|verify} messages.
         * @function encodeDelimited
         * @memberof zho.NodeStatus
         * @static
         * @param {zho.INodeStatus} message NodeStatus message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        NodeStatus.encodeDelimited = function encodeDelimited(message, writer) {
            return this.encode(message, writer).ldelim();
        };

        /**
         * Decodes a NodeStatus message from the specified reader or buffer.
         * @function decode
         * @memberof zho.NodeStatus
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @param {number} [length] Message length if known beforehand
         * @returns {zho.NodeStatus} NodeStatus
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        NodeStatus.decode = function decode(reader, length, error) {
            if (!(reader instanceof $Reader))
                reader = $Reader.create(reader);
            let end = length === undefined ? reader.len : reader.pos + length, message = new $root.zho.NodeStatus();
            while (reader.pos < end) {
                let tag = reader.uint32();
                if (tag === error)
                    break;
                switch (tag >>> 3) {
                case 1: {
                        message.nodeId = reader.string();
                        break;
                    }
                case 2: {
                        message.nodeType = reader.string();
                        break;
                    }
                case 3: {
                        message.online = reader.bool();
                        break;
                    }
                case 4: {
                        message.lastHeartbeat = reader.int64();
                        break;
                    }
                case 5: {
                        if (!(message.capabilities && message.capabilities.length))
                            message.capabilities = [];
                        message.capabilities.push(reader.string());
                        break;
                    }
                default:
                    reader.skipType(tag & 7);
                    break;
                }
            }
            return message;
        };

        /**
         * Decodes a NodeStatus message from the specified reader or buffer, length delimited.
         * @function decodeDelimited
         * @memberof zho.NodeStatus
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @returns {zho.NodeStatus} NodeStatus
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        NodeStatus.decodeDelimited = function decodeDelimited(reader) {
            if (!(reader instanceof $Reader))
                reader = new $Reader(reader);
            return this.decode(reader, reader.uint32());
        };

        /**
         * Verifies a NodeStatus message.
         * @function verify
         * @memberof zho.NodeStatus
         * @static
         * @param {Object.<string,*>} message Plain object to verify
         * @returns {string|null} `null` if valid, otherwise the reason why it is not
         */
        NodeStatus.verify = function verify(message) {
            if (typeof message !== "object" || message === null)
                return "object expected";
            if (message.nodeId != null && message.hasOwnProperty("nodeId"))
                if (!$util.isString(message.nodeId))
                    return "nodeId: string expected";
            if (message.nodeType != null && message.hasOwnProperty("nodeType"))
                if (!$util.isString(message.nodeType))
                    return "nodeType: string expected";
            if (message.online != null && message.hasOwnProperty("online"))
                if (typeof message.online !== "boolean")
                    return "online: boolean expected";
            if (message.lastHeartbeat != null && message.hasOwnProperty("lastHeartbeat"))
                if (!$util.isInteger(message.lastHeartbeat) && !(message.lastHeartbeat && $util.isInteger(message.lastHeartbeat.low) && $util.isInteger(message.lastHeartbeat.high)))
                    return "lastHeartbeat: integer|Long expected";
            if (message.capabilities != null && message.hasOwnProperty("capabilities")) {
                if (!Array.isArray(message.capabilities))
                    return "capabilities: array expected";
                for (let i = 0; i < message.capabilities.length; ++i)
                    if (!$util.isString(message.capabilities[i]))
                        return "capabilities: string[] expected";
            }
            return null;
        };

        /**
         * Creates a NodeStatus message from a plain object. Also converts values to their respective internal types.
         * @function fromObject
         * @memberof zho.NodeStatus
         * @static
         * @param {Object.<string,*>} object Plain object
         * @returns {zho.NodeStatus} NodeStatus
         */
        NodeStatus.fromObject = function fromObject(object) {
            if (object instanceof $root.zho.NodeStatus)
                return object;
            let message = new $root.zho.NodeStatus();
            if (object.nodeId != null)
                message.nodeId = String(object.nodeId);
            if (object.nodeType != null)
                message.nodeType = String(object.nodeType);
            if (object.online != null)
                message.online = Boolean(object.online);
            if (object.lastHeartbeat != null)
                if ($util.Long)
                    (message.lastHeartbeat = $util.Long.fromValue(object.lastHeartbeat)).unsigned = false;
                else if (typeof object.lastHeartbeat === "string")
                    message.lastHeartbeat = parseInt(object.lastHeartbeat, 10);
                else if (typeof object.lastHeartbeat === "number")
                    message.lastHeartbeat = object.lastHeartbeat;
                else if (typeof object.lastHeartbeat === "object")
                    message.lastHeartbeat = new $util.LongBits(object.lastHeartbeat.low >>> 0, object.lastHeartbeat.high >>> 0).toNumber();
            if (object.capabilities) {
                if (!Array.isArray(object.capabilities))
                    throw TypeError(".zho.NodeStatus.capabilities: array expected");
                message.capabilities = [];
                for (let i = 0; i < object.capabilities.length; ++i)
                    message.capabilities[i] = String(object.capabilities[i]);
            }
            return message;
        };

        /**
         * Creates a plain object from a NodeStatus message. Also converts values to other types if specified.
         * @function toObject
         * @memberof zho.NodeStatus
         * @static
         * @param {zho.NodeStatus} message NodeStatus
         * @param {$protobuf.IConversionOptions} [options] Conversion options
         * @returns {Object.<string,*>} Plain object
         */
        NodeStatus.toObject = function toObject(message, options) {
            if (!options)
                options = {};
            let object = {};
            if (options.arrays || options.defaults)
                object.capabilities = [];
            if (options.defaults) {
                object.nodeId = "";
                object.nodeType = "";
                object.online = false;
                if ($util.Long) {
                    let long = new $util.Long(0, 0, false);
                    object.lastHeartbeat = options.longs === String ? long.toString() : options.longs === Number ? long.toNumber() : long;
                } else
                    object.lastHeartbeat = options.longs === String ? "0" : 0;
            }
            if (message.nodeId != null && message.hasOwnProperty("nodeId"))
                object.nodeId = message.nodeId;
            if (message.nodeType != null && message.hasOwnProperty("nodeType"))
                object.nodeType = message.nodeType;
            if (message.online != null && message.hasOwnProperty("online"))
                object.online = message.online;
            if (message.lastHeartbeat != null && message.hasOwnProperty("lastHeartbeat"))
                if (typeof message.lastHeartbeat === "number")
                    object.lastHeartbeat = options.longs === String ? String(message.lastHeartbeat) : message.lastHeartbeat;
                else
                    object.lastHeartbeat = options.longs === String ? $util.Long.prototype.toString.call(message.lastHeartbeat) : options.longs === Number ? new $util.LongBits(message.lastHeartbeat.low >>> 0, message.lastHeartbeat.high >>> 0).toNumber() : message.lastHeartbeat;
            if (message.capabilities && message.capabilities.length) {
                object.capabilities = [];
                for (let j = 0; j < message.capabilities.length; ++j)
                    object.capabilities[j] = message.capabilities[j];
            }
            return object;
        };

        /**
         * Converts this NodeStatus to JSON.
         * @function toJSON
         * @memberof zho.NodeStatus
         * @instance
         * @returns {Object.<string,*>} JSON object
         */
        NodeStatus.prototype.toJSON = function toJSON() {
            return this.constructor.toObject(this, $protobuf.util.toJSONOptions);
        };

        /**
         * Gets the default type url for NodeStatus
         * @function getTypeUrl
         * @memberof zho.NodeStatus
         * @static
         * @param {string} [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns {string} The default type url
         */
        NodeStatus.getTypeUrl = function getTypeUrl(typeUrlPrefix) {
            if (typeUrlPrefix === undefined) {
                typeUrlPrefix = "type.googleapis.com";
            }
            return typeUrlPrefix + "/zho.NodeStatus";
        };

        return NodeStatus;
    })();

    zho.UINotify = (function() {

        /**
         * Properties of a UINotify.
         * @memberof zho
         * @interface IUINotify
         * @property {string|null} [msg] UINotify msg
         * @property {number|null} [level] UINotify level
         * @property {number|Long|null} [timestamp] UINotify timestamp
         */

        /**
         * Constructs a new UINotify.
         * @memberof zho
         * @classdesc Represents a UINotify.
         * @implements IUINotify
         * @constructor
         * @param {zho.IUINotify=} [properties] Properties to set
         */
        function UINotify(properties) {
            if (properties)
                for (let keys = Object.keys(properties), i = 0; i < keys.length; ++i)
                    if (properties[keys[i]] != null)
                        this[keys[i]] = properties[keys[i]];
        }

        /**
         * UINotify msg.
         * @member {string} msg
         * @memberof zho.UINotify
         * @instance
         */
        UINotify.prototype.msg = "";

        /**
         * UINotify level.
         * @member {number} level
         * @memberof zho.UINotify
         * @instance
         */
        UINotify.prototype.level = 0;

        /**
         * UINotify timestamp.
         * @member {number|Long} timestamp
         * @memberof zho.UINotify
         * @instance
         */
        UINotify.prototype.timestamp = $util.Long ? $util.Long.fromBits(0,0,false) : 0;

        /**
         * Creates a new UINotify instance using the specified properties.
         * @function create
         * @memberof zho.UINotify
         * @static
         * @param {zho.IUINotify=} [properties] Properties to set
         * @returns {zho.UINotify} UINotify instance
         */
        UINotify.create = function create(properties) {
            return new UINotify(properties);
        };

        /**
         * Encodes the specified UINotify message. Does not implicitly {@link zho.UINotify.verify|verify} messages.
         * @function encode
         * @memberof zho.UINotify
         * @static
         * @param {zho.IUINotify} message UINotify message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        UINotify.encode = function encode(message, writer) {
            if (!writer)
                writer = $Writer.create();
            if (message.msg != null && Object.hasOwnProperty.call(message, "msg"))
                writer.uint32(/* id 1, wireType 2 =*/10).string(message.msg);
            if (message.level != null && Object.hasOwnProperty.call(message, "level"))
                writer.uint32(/* id 2, wireType 0 =*/16).int32(message.level);
            if (message.timestamp != null && Object.hasOwnProperty.call(message, "timestamp"))
                writer.uint32(/* id 3, wireType 0 =*/24).int64(message.timestamp);
            return writer;
        };

        /**
         * Encodes the specified UINotify message, length delimited. Does not implicitly {@link zho.UINotify.verify|verify} messages.
         * @function encodeDelimited
         * @memberof zho.UINotify
         * @static
         * @param {zho.IUINotify} message UINotify message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        UINotify.encodeDelimited = function encodeDelimited(message, writer) {
            return this.encode(message, writer).ldelim();
        };

        /**
         * Decodes a UINotify message from the specified reader or buffer.
         * @function decode
         * @memberof zho.UINotify
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @param {number} [length] Message length if known beforehand
         * @returns {zho.UINotify} UINotify
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        UINotify.decode = function decode(reader, length, error) {
            if (!(reader instanceof $Reader))
                reader = $Reader.create(reader);
            let end = length === undefined ? reader.len : reader.pos + length, message = new $root.zho.UINotify();
            while (reader.pos < end) {
                let tag = reader.uint32();
                if (tag === error)
                    break;
                switch (tag >>> 3) {
                case 1: {
                        message.msg = reader.string();
                        break;
                    }
                case 2: {
                        message.level = reader.int32();
                        break;
                    }
                case 3: {
                        message.timestamp = reader.int64();
                        break;
                    }
                default:
                    reader.skipType(tag & 7);
                    break;
                }
            }
            return message;
        };

        /**
         * Decodes a UINotify message from the specified reader or buffer, length delimited.
         * @function decodeDelimited
         * @memberof zho.UINotify
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @returns {zho.UINotify} UINotify
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        UINotify.decodeDelimited = function decodeDelimited(reader) {
            if (!(reader instanceof $Reader))
                reader = new $Reader(reader);
            return this.decode(reader, reader.uint32());
        };

        /**
         * Verifies a UINotify message.
         * @function verify
         * @memberof zho.UINotify
         * @static
         * @param {Object.<string,*>} message Plain object to verify
         * @returns {string|null} `null` if valid, otherwise the reason why it is not
         */
        UINotify.verify = function verify(message) {
            if (typeof message !== "object" || message === null)
                return "object expected";
            if (message.msg != null && message.hasOwnProperty("msg"))
                if (!$util.isString(message.msg))
                    return "msg: string expected";
            if (message.level != null && message.hasOwnProperty("level"))
                if (!$util.isInteger(message.level))
                    return "level: integer expected";
            if (message.timestamp != null && message.hasOwnProperty("timestamp"))
                if (!$util.isInteger(message.timestamp) && !(message.timestamp && $util.isInteger(message.timestamp.low) && $util.isInteger(message.timestamp.high)))
                    return "timestamp: integer|Long expected";
            return null;
        };

        /**
         * Creates a UINotify message from a plain object. Also converts values to their respective internal types.
         * @function fromObject
         * @memberof zho.UINotify
         * @static
         * @param {Object.<string,*>} object Plain object
         * @returns {zho.UINotify} UINotify
         */
        UINotify.fromObject = function fromObject(object) {
            if (object instanceof $root.zho.UINotify)
                return object;
            let message = new $root.zho.UINotify();
            if (object.msg != null)
                message.msg = String(object.msg);
            if (object.level != null)
                message.level = object.level | 0;
            if (object.timestamp != null)
                if ($util.Long)
                    (message.timestamp = $util.Long.fromValue(object.timestamp)).unsigned = false;
                else if (typeof object.timestamp === "string")
                    message.timestamp = parseInt(object.timestamp, 10);
                else if (typeof object.timestamp === "number")
                    message.timestamp = object.timestamp;
                else if (typeof object.timestamp === "object")
                    message.timestamp = new $util.LongBits(object.timestamp.low >>> 0, object.timestamp.high >>> 0).toNumber();
            return message;
        };

        /**
         * Creates a plain object from a UINotify message. Also converts values to other types if specified.
         * @function toObject
         * @memberof zho.UINotify
         * @static
         * @param {zho.UINotify} message UINotify
         * @param {$protobuf.IConversionOptions} [options] Conversion options
         * @returns {Object.<string,*>} Plain object
         */
        UINotify.toObject = function toObject(message, options) {
            if (!options)
                options = {};
            let object = {};
            if (options.defaults) {
                object.msg = "";
                object.level = 0;
                if ($util.Long) {
                    let long = new $util.Long(0, 0, false);
                    object.timestamp = options.longs === String ? long.toString() : options.longs === Number ? long.toNumber() : long;
                } else
                    object.timestamp = options.longs === String ? "0" : 0;
            }
            if (message.msg != null && message.hasOwnProperty("msg"))
                object.msg = message.msg;
            if (message.level != null && message.hasOwnProperty("level"))
                object.level = message.level;
            if (message.timestamp != null && message.hasOwnProperty("timestamp"))
                if (typeof message.timestamp === "number")
                    object.timestamp = options.longs === String ? String(message.timestamp) : message.timestamp;
                else
                    object.timestamp = options.longs === String ? $util.Long.prototype.toString.call(message.timestamp) : options.longs === Number ? new $util.LongBits(message.timestamp.low >>> 0, message.timestamp.high >>> 0).toNumber() : message.timestamp;
            return object;
        };

        /**
         * Converts this UINotify to JSON.
         * @function toJSON
         * @memberof zho.UINotify
         * @instance
         * @returns {Object.<string,*>} JSON object
         */
        UINotify.prototype.toJSON = function toJSON() {
            return this.constructor.toObject(this, $protobuf.util.toJSONOptions);
        };

        /**
         * Gets the default type url for UINotify
         * @function getTypeUrl
         * @memberof zho.UINotify
         * @static
         * @param {string} [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns {string} The default type url
         */
        UINotify.getTypeUrl = function getTypeUrl(typeUrlPrefix) {
            if (typeUrlPrefix === undefined) {
                typeUrlPrefix = "type.googleapis.com";
            }
            return typeUrlPrefix + "/zho.UINotify";
        };

        return UINotify;
    })();

    zho.RegisterRequest = (function() {

        /**
         * Properties of a RegisterRequest.
         * @memberof zho
         * @interface IRegisterRequest
         * @property {string|null} [nodeId] RegisterRequest nodeId
         * @property {string|null} [nodeType] RegisterRequest nodeType
         * @property {Array.<string>|null} [capabilities] RegisterRequest capabilities
         */

        /**
         * Constructs a new RegisterRequest.
         * @memberof zho
         * @classdesc Represents a RegisterRequest.
         * @implements IRegisterRequest
         * @constructor
         * @param {zho.IRegisterRequest=} [properties] Properties to set
         */
        function RegisterRequest(properties) {
            this.capabilities = [];
            if (properties)
                for (let keys = Object.keys(properties), i = 0; i < keys.length; ++i)
                    if (properties[keys[i]] != null)
                        this[keys[i]] = properties[keys[i]];
        }

        /**
         * RegisterRequest nodeId.
         * @member {string} nodeId
         * @memberof zho.RegisterRequest
         * @instance
         */
        RegisterRequest.prototype.nodeId = "";

        /**
         * RegisterRequest nodeType.
         * @member {string} nodeType
         * @memberof zho.RegisterRequest
         * @instance
         */
        RegisterRequest.prototype.nodeType = "";

        /**
         * RegisterRequest capabilities.
         * @member {Array.<string>} capabilities
         * @memberof zho.RegisterRequest
         * @instance
         */
        RegisterRequest.prototype.capabilities = $util.emptyArray;

        /**
         * Creates a new RegisterRequest instance using the specified properties.
         * @function create
         * @memberof zho.RegisterRequest
         * @static
         * @param {zho.IRegisterRequest=} [properties] Properties to set
         * @returns {zho.RegisterRequest} RegisterRequest instance
         */
        RegisterRequest.create = function create(properties) {
            return new RegisterRequest(properties);
        };

        /**
         * Encodes the specified RegisterRequest message. Does not implicitly {@link zho.RegisterRequest.verify|verify} messages.
         * @function encode
         * @memberof zho.RegisterRequest
         * @static
         * @param {zho.IRegisterRequest} message RegisterRequest message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        RegisterRequest.encode = function encode(message, writer) {
            if (!writer)
                writer = $Writer.create();
            if (message.nodeId != null && Object.hasOwnProperty.call(message, "nodeId"))
                writer.uint32(/* id 1, wireType 2 =*/10).string(message.nodeId);
            if (message.nodeType != null && Object.hasOwnProperty.call(message, "nodeType"))
                writer.uint32(/* id 2, wireType 2 =*/18).string(message.nodeType);
            if (message.capabilities != null && message.capabilities.length)
                for (let i = 0; i < message.capabilities.length; ++i)
                    writer.uint32(/* id 3, wireType 2 =*/26).string(message.capabilities[i]);
            return writer;
        };

        /**
         * Encodes the specified RegisterRequest message, length delimited. Does not implicitly {@link zho.RegisterRequest.verify|verify} messages.
         * @function encodeDelimited
         * @memberof zho.RegisterRequest
         * @static
         * @param {zho.IRegisterRequest} message RegisterRequest message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        RegisterRequest.encodeDelimited = function encodeDelimited(message, writer) {
            return this.encode(message, writer).ldelim();
        };

        /**
         * Decodes a RegisterRequest message from the specified reader or buffer.
         * @function decode
         * @memberof zho.RegisterRequest
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @param {number} [length] Message length if known beforehand
         * @returns {zho.RegisterRequest} RegisterRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        RegisterRequest.decode = function decode(reader, length, error) {
            if (!(reader instanceof $Reader))
                reader = $Reader.create(reader);
            let end = length === undefined ? reader.len : reader.pos + length, message = new $root.zho.RegisterRequest();
            while (reader.pos < end) {
                let tag = reader.uint32();
                if (tag === error)
                    break;
                switch (tag >>> 3) {
                case 1: {
                        message.nodeId = reader.string();
                        break;
                    }
                case 2: {
                        message.nodeType = reader.string();
                        break;
                    }
                case 3: {
                        if (!(message.capabilities && message.capabilities.length))
                            message.capabilities = [];
                        message.capabilities.push(reader.string());
                        break;
                    }
                default:
                    reader.skipType(tag & 7);
                    break;
                }
            }
            return message;
        };

        /**
         * Decodes a RegisterRequest message from the specified reader or buffer, length delimited.
         * @function decodeDelimited
         * @memberof zho.RegisterRequest
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @returns {zho.RegisterRequest} RegisterRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        RegisterRequest.decodeDelimited = function decodeDelimited(reader) {
            if (!(reader instanceof $Reader))
                reader = new $Reader(reader);
            return this.decode(reader, reader.uint32());
        };

        /**
         * Verifies a RegisterRequest message.
         * @function verify
         * @memberof zho.RegisterRequest
         * @static
         * @param {Object.<string,*>} message Plain object to verify
         * @returns {string|null} `null` if valid, otherwise the reason why it is not
         */
        RegisterRequest.verify = function verify(message) {
            if (typeof message !== "object" || message === null)
                return "object expected";
            if (message.nodeId != null && message.hasOwnProperty("nodeId"))
                if (!$util.isString(message.nodeId))
                    return "nodeId: string expected";
            if (message.nodeType != null && message.hasOwnProperty("nodeType"))
                if (!$util.isString(message.nodeType))
                    return "nodeType: string expected";
            if (message.capabilities != null && message.hasOwnProperty("capabilities")) {
                if (!Array.isArray(message.capabilities))
                    return "capabilities: array expected";
                for (let i = 0; i < message.capabilities.length; ++i)
                    if (!$util.isString(message.capabilities[i]))
                        return "capabilities: string[] expected";
            }
            return null;
        };

        /**
         * Creates a RegisterRequest message from a plain object. Also converts values to their respective internal types.
         * @function fromObject
         * @memberof zho.RegisterRequest
         * @static
         * @param {Object.<string,*>} object Plain object
         * @returns {zho.RegisterRequest} RegisterRequest
         */
        RegisterRequest.fromObject = function fromObject(object) {
            if (object instanceof $root.zho.RegisterRequest)
                return object;
            let message = new $root.zho.RegisterRequest();
            if (object.nodeId != null)
                message.nodeId = String(object.nodeId);
            if (object.nodeType != null)
                message.nodeType = String(object.nodeType);
            if (object.capabilities) {
                if (!Array.isArray(object.capabilities))
                    throw TypeError(".zho.RegisterRequest.capabilities: array expected");
                message.capabilities = [];
                for (let i = 0; i < object.capabilities.length; ++i)
                    message.capabilities[i] = String(object.capabilities[i]);
            }
            return message;
        };

        /**
         * Creates a plain object from a RegisterRequest message. Also converts values to other types if specified.
         * @function toObject
         * @memberof zho.RegisterRequest
         * @static
         * @param {zho.RegisterRequest} message RegisterRequest
         * @param {$protobuf.IConversionOptions} [options] Conversion options
         * @returns {Object.<string,*>} Plain object
         */
        RegisterRequest.toObject = function toObject(message, options) {
            if (!options)
                options = {};
            let object = {};
            if (options.arrays || options.defaults)
                object.capabilities = [];
            if (options.defaults) {
                object.nodeId = "";
                object.nodeType = "";
            }
            if (message.nodeId != null && message.hasOwnProperty("nodeId"))
                object.nodeId = message.nodeId;
            if (message.nodeType != null && message.hasOwnProperty("nodeType"))
                object.nodeType = message.nodeType;
            if (message.capabilities && message.capabilities.length) {
                object.capabilities = [];
                for (let j = 0; j < message.capabilities.length; ++j)
                    object.capabilities[j] = message.capabilities[j];
            }
            return object;
        };

        /**
         * Converts this RegisterRequest to JSON.
         * @function toJSON
         * @memberof zho.RegisterRequest
         * @instance
         * @returns {Object.<string,*>} JSON object
         */
        RegisterRequest.prototype.toJSON = function toJSON() {
            return this.constructor.toObject(this, $protobuf.util.toJSONOptions);
        };

        /**
         * Gets the default type url for RegisterRequest
         * @function getTypeUrl
         * @memberof zho.RegisterRequest
         * @static
         * @param {string} [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns {string} The default type url
         */
        RegisterRequest.getTypeUrl = function getTypeUrl(typeUrlPrefix) {
            if (typeUrlPrefix === undefined) {
                typeUrlPrefix = "type.googleapis.com";
            }
            return typeUrlPrefix + "/zho.RegisterRequest";
        };

        return RegisterRequest;
    })();

    zho.RegisterResponse = (function() {

        /**
         * Properties of a RegisterResponse.
         * @memberof zho
         * @interface IRegisterResponse
         * @property {boolean|null} [success] RegisterResponse success
         * @property {string|null} [message] RegisterResponse message
         */

        /**
         * Constructs a new RegisterResponse.
         * @memberof zho
         * @classdesc Represents a RegisterResponse.
         * @implements IRegisterResponse
         * @constructor
         * @param {zho.IRegisterResponse=} [properties] Properties to set
         */
        function RegisterResponse(properties) {
            if (properties)
                for (let keys = Object.keys(properties), i = 0; i < keys.length; ++i)
                    if (properties[keys[i]] != null)
                        this[keys[i]] = properties[keys[i]];
        }

        /**
         * RegisterResponse success.
         * @member {boolean} success
         * @memberof zho.RegisterResponse
         * @instance
         */
        RegisterResponse.prototype.success = false;

        /**
         * RegisterResponse message.
         * @member {string} message
         * @memberof zho.RegisterResponse
         * @instance
         */
        RegisterResponse.prototype.message = "";

        /**
         * Creates a new RegisterResponse instance using the specified properties.
         * @function create
         * @memberof zho.RegisterResponse
         * @static
         * @param {zho.IRegisterResponse=} [properties] Properties to set
         * @returns {zho.RegisterResponse} RegisterResponse instance
         */
        RegisterResponse.create = function create(properties) {
            return new RegisterResponse(properties);
        };

        /**
         * Encodes the specified RegisterResponse message. Does not implicitly {@link zho.RegisterResponse.verify|verify} messages.
         * @function encode
         * @memberof zho.RegisterResponse
         * @static
         * @param {zho.IRegisterResponse} message RegisterResponse message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        RegisterResponse.encode = function encode(message, writer) {
            if (!writer)
                writer = $Writer.create();
            if (message.success != null && Object.hasOwnProperty.call(message, "success"))
                writer.uint32(/* id 1, wireType 0 =*/8).bool(message.success);
            if (message.message != null && Object.hasOwnProperty.call(message, "message"))
                writer.uint32(/* id 2, wireType 2 =*/18).string(message.message);
            return writer;
        };

        /**
         * Encodes the specified RegisterResponse message, length delimited. Does not implicitly {@link zho.RegisterResponse.verify|verify} messages.
         * @function encodeDelimited
         * @memberof zho.RegisterResponse
         * @static
         * @param {zho.IRegisterResponse} message RegisterResponse message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        RegisterResponse.encodeDelimited = function encodeDelimited(message, writer) {
            return this.encode(message, writer).ldelim();
        };

        /**
         * Decodes a RegisterResponse message from the specified reader or buffer.
         * @function decode
         * @memberof zho.RegisterResponse
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @param {number} [length] Message length if known beforehand
         * @returns {zho.RegisterResponse} RegisterResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        RegisterResponse.decode = function decode(reader, length, error) {
            if (!(reader instanceof $Reader))
                reader = $Reader.create(reader);
            let end = length === undefined ? reader.len : reader.pos + length, message = new $root.zho.RegisterResponse();
            while (reader.pos < end) {
                let tag = reader.uint32();
                if (tag === error)
                    break;
                switch (tag >>> 3) {
                case 1: {
                        message.success = reader.bool();
                        break;
                    }
                case 2: {
                        message.message = reader.string();
                        break;
                    }
                default:
                    reader.skipType(tag & 7);
                    break;
                }
            }
            return message;
        };

        /**
         * Decodes a RegisterResponse message from the specified reader or buffer, length delimited.
         * @function decodeDelimited
         * @memberof zho.RegisterResponse
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @returns {zho.RegisterResponse} RegisterResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        RegisterResponse.decodeDelimited = function decodeDelimited(reader) {
            if (!(reader instanceof $Reader))
                reader = new $Reader(reader);
            return this.decode(reader, reader.uint32());
        };

        /**
         * Verifies a RegisterResponse message.
         * @function verify
         * @memberof zho.RegisterResponse
         * @static
         * @param {Object.<string,*>} message Plain object to verify
         * @returns {string|null} `null` if valid, otherwise the reason why it is not
         */
        RegisterResponse.verify = function verify(message) {
            if (typeof message !== "object" || message === null)
                return "object expected";
            if (message.success != null && message.hasOwnProperty("success"))
                if (typeof message.success !== "boolean")
                    return "success: boolean expected";
            if (message.message != null && message.hasOwnProperty("message"))
                if (!$util.isString(message.message))
                    return "message: string expected";
            return null;
        };

        /**
         * Creates a RegisterResponse message from a plain object. Also converts values to their respective internal types.
         * @function fromObject
         * @memberof zho.RegisterResponse
         * @static
         * @param {Object.<string,*>} object Plain object
         * @returns {zho.RegisterResponse} RegisterResponse
         */
        RegisterResponse.fromObject = function fromObject(object) {
            if (object instanceof $root.zho.RegisterResponse)
                return object;
            let message = new $root.zho.RegisterResponse();
            if (object.success != null)
                message.success = Boolean(object.success);
            if (object.message != null)
                message.message = String(object.message);
            return message;
        };

        /**
         * Creates a plain object from a RegisterResponse message. Also converts values to other types if specified.
         * @function toObject
         * @memberof zho.RegisterResponse
         * @static
         * @param {zho.RegisterResponse} message RegisterResponse
         * @param {$protobuf.IConversionOptions} [options] Conversion options
         * @returns {Object.<string,*>} Plain object
         */
        RegisterResponse.toObject = function toObject(message, options) {
            if (!options)
                options = {};
            let object = {};
            if (options.defaults) {
                object.success = false;
                object.message = "";
            }
            if (message.success != null && message.hasOwnProperty("success"))
                object.success = message.success;
            if (message.message != null && message.hasOwnProperty("message"))
                object.message = message.message;
            return object;
        };

        /**
         * Converts this RegisterResponse to JSON.
         * @function toJSON
         * @memberof zho.RegisterResponse
         * @instance
         * @returns {Object.<string,*>} JSON object
         */
        RegisterResponse.prototype.toJSON = function toJSON() {
            return this.constructor.toObject(this, $protobuf.util.toJSONOptions);
        };

        /**
         * Gets the default type url for RegisterResponse
         * @function getTypeUrl
         * @memberof zho.RegisterResponse
         * @static
         * @param {string} [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns {string} The default type url
         */
        RegisterResponse.getTypeUrl = function getTypeUrl(typeUrlPrefix) {
            if (typeUrlPrefix === undefined) {
                typeUrlPrefix = "type.googleapis.com";
            }
            return typeUrlPrefix + "/zho.RegisterResponse";
        };

        return RegisterResponse;
    })();

    zho.NodeListRequest = (function() {

        /**
         * Properties of a NodeListRequest.
         * @memberof zho
         * @interface INodeListRequest
         * @property {string|null} [filter] NodeListRequest filter
         */

        /**
         * Constructs a new NodeListRequest.
         * @memberof zho
         * @classdesc Represents a NodeListRequest.
         * @implements INodeListRequest
         * @constructor
         * @param {zho.INodeListRequest=} [properties] Properties to set
         */
        function NodeListRequest(properties) {
            if (properties)
                for (let keys = Object.keys(properties), i = 0; i < keys.length; ++i)
                    if (properties[keys[i]] != null)
                        this[keys[i]] = properties[keys[i]];
        }

        /**
         * NodeListRequest filter.
         * @member {string} filter
         * @memberof zho.NodeListRequest
         * @instance
         */
        NodeListRequest.prototype.filter = "";

        /**
         * Creates a new NodeListRequest instance using the specified properties.
         * @function create
         * @memberof zho.NodeListRequest
         * @static
         * @param {zho.INodeListRequest=} [properties] Properties to set
         * @returns {zho.NodeListRequest} NodeListRequest instance
         */
        NodeListRequest.create = function create(properties) {
            return new NodeListRequest(properties);
        };

        /**
         * Encodes the specified NodeListRequest message. Does not implicitly {@link zho.NodeListRequest.verify|verify} messages.
         * @function encode
         * @memberof zho.NodeListRequest
         * @static
         * @param {zho.INodeListRequest} message NodeListRequest message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        NodeListRequest.encode = function encode(message, writer) {
            if (!writer)
                writer = $Writer.create();
            if (message.filter != null && Object.hasOwnProperty.call(message, "filter"))
                writer.uint32(/* id 1, wireType 2 =*/10).string(message.filter);
            return writer;
        };

        /**
         * Encodes the specified NodeListRequest message, length delimited. Does not implicitly {@link zho.NodeListRequest.verify|verify} messages.
         * @function encodeDelimited
         * @memberof zho.NodeListRequest
         * @static
         * @param {zho.INodeListRequest} message NodeListRequest message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        NodeListRequest.encodeDelimited = function encodeDelimited(message, writer) {
            return this.encode(message, writer).ldelim();
        };

        /**
         * Decodes a NodeListRequest message from the specified reader or buffer.
         * @function decode
         * @memberof zho.NodeListRequest
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @param {number} [length] Message length if known beforehand
         * @returns {zho.NodeListRequest} NodeListRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        NodeListRequest.decode = function decode(reader, length, error) {
            if (!(reader instanceof $Reader))
                reader = $Reader.create(reader);
            let end = length === undefined ? reader.len : reader.pos + length, message = new $root.zho.NodeListRequest();
            while (reader.pos < end) {
                let tag = reader.uint32();
                if (tag === error)
                    break;
                switch (tag >>> 3) {
                case 1: {
                        message.filter = reader.string();
                        break;
                    }
                default:
                    reader.skipType(tag & 7);
                    break;
                }
            }
            return message;
        };

        /**
         * Decodes a NodeListRequest message from the specified reader or buffer, length delimited.
         * @function decodeDelimited
         * @memberof zho.NodeListRequest
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @returns {zho.NodeListRequest} NodeListRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        NodeListRequest.decodeDelimited = function decodeDelimited(reader) {
            if (!(reader instanceof $Reader))
                reader = new $Reader(reader);
            return this.decode(reader, reader.uint32());
        };

        /**
         * Verifies a NodeListRequest message.
         * @function verify
         * @memberof zho.NodeListRequest
         * @static
         * @param {Object.<string,*>} message Plain object to verify
         * @returns {string|null} `null` if valid, otherwise the reason why it is not
         */
        NodeListRequest.verify = function verify(message) {
            if (typeof message !== "object" || message === null)
                return "object expected";
            if (message.filter != null && message.hasOwnProperty("filter"))
                if (!$util.isString(message.filter))
                    return "filter: string expected";
            return null;
        };

        /**
         * Creates a NodeListRequest message from a plain object. Also converts values to their respective internal types.
         * @function fromObject
         * @memberof zho.NodeListRequest
         * @static
         * @param {Object.<string,*>} object Plain object
         * @returns {zho.NodeListRequest} NodeListRequest
         */
        NodeListRequest.fromObject = function fromObject(object) {
            if (object instanceof $root.zho.NodeListRequest)
                return object;
            let message = new $root.zho.NodeListRequest();
            if (object.filter != null)
                message.filter = String(object.filter);
            return message;
        };

        /**
         * Creates a plain object from a NodeListRequest message. Also converts values to other types if specified.
         * @function toObject
         * @memberof zho.NodeListRequest
         * @static
         * @param {zho.NodeListRequest} message NodeListRequest
         * @param {$protobuf.IConversionOptions} [options] Conversion options
         * @returns {Object.<string,*>} Plain object
         */
        NodeListRequest.toObject = function toObject(message, options) {
            if (!options)
                options = {};
            let object = {};
            if (options.defaults)
                object.filter = "";
            if (message.filter != null && message.hasOwnProperty("filter"))
                object.filter = message.filter;
            return object;
        };

        /**
         * Converts this NodeListRequest to JSON.
         * @function toJSON
         * @memberof zho.NodeListRequest
         * @instance
         * @returns {Object.<string,*>} JSON object
         */
        NodeListRequest.prototype.toJSON = function toJSON() {
            return this.constructor.toObject(this, $protobuf.util.toJSONOptions);
        };

        /**
         * Gets the default type url for NodeListRequest
         * @function getTypeUrl
         * @memberof zho.NodeListRequest
         * @static
         * @param {string} [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns {string} The default type url
         */
        NodeListRequest.getTypeUrl = function getTypeUrl(typeUrlPrefix) {
            if (typeUrlPrefix === undefined) {
                typeUrlPrefix = "type.googleapis.com";
            }
            return typeUrlPrefix + "/zho.NodeListRequest";
        };

        return NodeListRequest;
    })();

    zho.NodeListResponse = (function() {

        /**
         * Properties of a NodeListResponse.
         * @memberof zho
         * @interface INodeListResponse
         * @property {Array.<zho.INodeStatus>|null} [nodes] NodeListResponse nodes
         */

        /**
         * Constructs a new NodeListResponse.
         * @memberof zho
         * @classdesc Represents a NodeListResponse.
         * @implements INodeListResponse
         * @constructor
         * @param {zho.INodeListResponse=} [properties] Properties to set
         */
        function NodeListResponse(properties) {
            this.nodes = [];
            if (properties)
                for (let keys = Object.keys(properties), i = 0; i < keys.length; ++i)
                    if (properties[keys[i]] != null)
                        this[keys[i]] = properties[keys[i]];
        }

        /**
         * NodeListResponse nodes.
         * @member {Array.<zho.INodeStatus>} nodes
         * @memberof zho.NodeListResponse
         * @instance
         */
        NodeListResponse.prototype.nodes = $util.emptyArray;

        /**
         * Creates a new NodeListResponse instance using the specified properties.
         * @function create
         * @memberof zho.NodeListResponse
         * @static
         * @param {zho.INodeListResponse=} [properties] Properties to set
         * @returns {zho.NodeListResponse} NodeListResponse instance
         */
        NodeListResponse.create = function create(properties) {
            return new NodeListResponse(properties);
        };

        /**
         * Encodes the specified NodeListResponse message. Does not implicitly {@link zho.NodeListResponse.verify|verify} messages.
         * @function encode
         * @memberof zho.NodeListResponse
         * @static
         * @param {zho.INodeListResponse} message NodeListResponse message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        NodeListResponse.encode = function encode(message, writer) {
            if (!writer)
                writer = $Writer.create();
            if (message.nodes != null && message.nodes.length)
                for (let i = 0; i < message.nodes.length; ++i)
                    $root.zho.NodeStatus.encode(message.nodes[i], writer.uint32(/* id 1, wireType 2 =*/10).fork()).ldelim();
            return writer;
        };

        /**
         * Encodes the specified NodeListResponse message, length delimited. Does not implicitly {@link zho.NodeListResponse.verify|verify} messages.
         * @function encodeDelimited
         * @memberof zho.NodeListResponse
         * @static
         * @param {zho.INodeListResponse} message NodeListResponse message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        NodeListResponse.encodeDelimited = function encodeDelimited(message, writer) {
            return this.encode(message, writer).ldelim();
        };

        /**
         * Decodes a NodeListResponse message from the specified reader or buffer.
         * @function decode
         * @memberof zho.NodeListResponse
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @param {number} [length] Message length if known beforehand
         * @returns {zho.NodeListResponse} NodeListResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        NodeListResponse.decode = function decode(reader, length, error) {
            if (!(reader instanceof $Reader))
                reader = $Reader.create(reader);
            let end = length === undefined ? reader.len : reader.pos + length, message = new $root.zho.NodeListResponse();
            while (reader.pos < end) {
                let tag = reader.uint32();
                if (tag === error)
                    break;
                switch (tag >>> 3) {
                case 1: {
                        if (!(message.nodes && message.nodes.length))
                            message.nodes = [];
                        message.nodes.push($root.zho.NodeStatus.decode(reader, reader.uint32()));
                        break;
                    }
                default:
                    reader.skipType(tag & 7);
                    break;
                }
            }
            return message;
        };

        /**
         * Decodes a NodeListResponse message from the specified reader or buffer, length delimited.
         * @function decodeDelimited
         * @memberof zho.NodeListResponse
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @returns {zho.NodeListResponse} NodeListResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        NodeListResponse.decodeDelimited = function decodeDelimited(reader) {
            if (!(reader instanceof $Reader))
                reader = new $Reader(reader);
            return this.decode(reader, reader.uint32());
        };

        /**
         * Verifies a NodeListResponse message.
         * @function verify
         * @memberof zho.NodeListResponse
         * @static
         * @param {Object.<string,*>} message Plain object to verify
         * @returns {string|null} `null` if valid, otherwise the reason why it is not
         */
        NodeListResponse.verify = function verify(message) {
            if (typeof message !== "object" || message === null)
                return "object expected";
            if (message.nodes != null && message.hasOwnProperty("nodes")) {
                if (!Array.isArray(message.nodes))
                    return "nodes: array expected";
                for (let i = 0; i < message.nodes.length; ++i) {
                    let error = $root.zho.NodeStatus.verify(message.nodes[i]);
                    if (error)
                        return "nodes." + error;
                }
            }
            return null;
        };

        /**
         * Creates a NodeListResponse message from a plain object. Also converts values to their respective internal types.
         * @function fromObject
         * @memberof zho.NodeListResponse
         * @static
         * @param {Object.<string,*>} object Plain object
         * @returns {zho.NodeListResponse} NodeListResponse
         */
        NodeListResponse.fromObject = function fromObject(object) {
            if (object instanceof $root.zho.NodeListResponse)
                return object;
            let message = new $root.zho.NodeListResponse();
            if (object.nodes) {
                if (!Array.isArray(object.nodes))
                    throw TypeError(".zho.NodeListResponse.nodes: array expected");
                message.nodes = [];
                for (let i = 0; i < object.nodes.length; ++i) {
                    if (typeof object.nodes[i] !== "object")
                        throw TypeError(".zho.NodeListResponse.nodes: object expected");
                    message.nodes[i] = $root.zho.NodeStatus.fromObject(object.nodes[i]);
                }
            }
            return message;
        };

        /**
         * Creates a plain object from a NodeListResponse message. Also converts values to other types if specified.
         * @function toObject
         * @memberof zho.NodeListResponse
         * @static
         * @param {zho.NodeListResponse} message NodeListResponse
         * @param {$protobuf.IConversionOptions} [options] Conversion options
         * @returns {Object.<string,*>} Plain object
         */
        NodeListResponse.toObject = function toObject(message, options) {
            if (!options)
                options = {};
            let object = {};
            if (options.arrays || options.defaults)
                object.nodes = [];
            if (message.nodes && message.nodes.length) {
                object.nodes = [];
                for (let j = 0; j < message.nodes.length; ++j)
                    object.nodes[j] = $root.zho.NodeStatus.toObject(message.nodes[j], options);
            }
            return object;
        };

        /**
         * Converts this NodeListResponse to JSON.
         * @function toJSON
         * @memberof zho.NodeListResponse
         * @instance
         * @returns {Object.<string,*>} JSON object
         */
        NodeListResponse.prototype.toJSON = function toJSON() {
            return this.constructor.toObject(this, $protobuf.util.toJSONOptions);
        };

        /**
         * Gets the default type url for NodeListResponse
         * @function getTypeUrl
         * @memberof zho.NodeListResponse
         * @static
         * @param {string} [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns {string} The default type url
         */
        NodeListResponse.getTypeUrl = function getTypeUrl(typeUrlPrefix) {
            if (typeUrlPrefix === undefined) {
                typeUrlPrefix = "type.googleapis.com";
            }
            return typeUrlPrefix + "/zho.NodeListResponse";
        };

        return NodeListResponse;
    })();

    /**
     * TaskState enum.
     * @name zho.TaskState
     * @enum {number}
     * @property {number} TASK_PENDING=0 TASK_PENDING value
     * @property {number} TASK_RUNNING=1 TASK_RUNNING value
     * @property {number} TASK_SUCCESS=2 TASK_SUCCESS value
     * @property {number} TASK_FAILED=3 TASK_FAILED value
     * @property {number} TASK_CANCELLED=4 TASK_CANCELLED value
     */
    zho.TaskState = (function() {
        const valuesById = {}, values = Object.create(valuesById);
        values[valuesById[0] = "TASK_PENDING"] = 0;
        values[valuesById[1] = "TASK_RUNNING"] = 1;
        values[valuesById[2] = "TASK_SUCCESS"] = 2;
        values[valuesById[3] = "TASK_FAILED"] = 3;
        values[valuesById[4] = "TASK_CANCELLED"] = 4;
        return values;
    })();

    zho.TaskInfo = (function() {

        /**
         * Properties of a TaskInfo.
         * @memberof zho
         * @interface ITaskInfo
         * @property {string|null} [taskId] TaskInfo taskId
         * @property {string|null} [taskName] TaskInfo taskName
         * @property {string|null} [nodeId] TaskInfo nodeId
         * @property {zho.TaskState|null} [state] TaskInfo state
         * @property {number|Long|null} [createdAt] TaskInfo createdAt
         * @property {number|Long|null} [startedAt] TaskInfo startedAt
         * @property {number|Long|null} [finishedAt] TaskInfo finishedAt
         * @property {string|null} [errorMsg] TaskInfo errorMsg
         */

        /**
         * Constructs a new TaskInfo.
         * @memberof zho
         * @classdesc Represents a TaskInfo.
         * @implements ITaskInfo
         * @constructor
         * @param {zho.ITaskInfo=} [properties] Properties to set
         */
        function TaskInfo(properties) {
            if (properties)
                for (let keys = Object.keys(properties), i = 0; i < keys.length; ++i)
                    if (properties[keys[i]] != null)
                        this[keys[i]] = properties[keys[i]];
        }

        /**
         * TaskInfo taskId.
         * @member {string} taskId
         * @memberof zho.TaskInfo
         * @instance
         */
        TaskInfo.prototype.taskId = "";

        /**
         * TaskInfo taskName.
         * @member {string} taskName
         * @memberof zho.TaskInfo
         * @instance
         */
        TaskInfo.prototype.taskName = "";

        /**
         * TaskInfo nodeId.
         * @member {string} nodeId
         * @memberof zho.TaskInfo
         * @instance
         */
        TaskInfo.prototype.nodeId = "";

        /**
         * TaskInfo state.
         * @member {zho.TaskState} state
         * @memberof zho.TaskInfo
         * @instance
         */
        TaskInfo.prototype.state = 0;

        /**
         * TaskInfo createdAt.
         * @member {number|Long} createdAt
         * @memberof zho.TaskInfo
         * @instance
         */
        TaskInfo.prototype.createdAt = $util.Long ? $util.Long.fromBits(0,0,false) : 0;

        /**
         * TaskInfo startedAt.
         * @member {number|Long} startedAt
         * @memberof zho.TaskInfo
         * @instance
         */
        TaskInfo.prototype.startedAt = $util.Long ? $util.Long.fromBits(0,0,false) : 0;

        /**
         * TaskInfo finishedAt.
         * @member {number|Long} finishedAt
         * @memberof zho.TaskInfo
         * @instance
         */
        TaskInfo.prototype.finishedAt = $util.Long ? $util.Long.fromBits(0,0,false) : 0;

        /**
         * TaskInfo errorMsg.
         * @member {string} errorMsg
         * @memberof zho.TaskInfo
         * @instance
         */
        TaskInfo.prototype.errorMsg = "";

        /**
         * Creates a new TaskInfo instance using the specified properties.
         * @function create
         * @memberof zho.TaskInfo
         * @static
         * @param {zho.ITaskInfo=} [properties] Properties to set
         * @returns {zho.TaskInfo} TaskInfo instance
         */
        TaskInfo.create = function create(properties) {
            return new TaskInfo(properties);
        };

        /**
         * Encodes the specified TaskInfo message. Does not implicitly {@link zho.TaskInfo.verify|verify} messages.
         * @function encode
         * @memberof zho.TaskInfo
         * @static
         * @param {zho.ITaskInfo} message TaskInfo message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        TaskInfo.encode = function encode(message, writer) {
            if (!writer)
                writer = $Writer.create();
            if (message.taskId != null && Object.hasOwnProperty.call(message, "taskId"))
                writer.uint32(/* id 1, wireType 2 =*/10).string(message.taskId);
            if (message.taskName != null && Object.hasOwnProperty.call(message, "taskName"))
                writer.uint32(/* id 2, wireType 2 =*/18).string(message.taskName);
            if (message.nodeId != null && Object.hasOwnProperty.call(message, "nodeId"))
                writer.uint32(/* id 3, wireType 2 =*/26).string(message.nodeId);
            if (message.state != null && Object.hasOwnProperty.call(message, "state"))
                writer.uint32(/* id 4, wireType 0 =*/32).int32(message.state);
            if (message.createdAt != null && Object.hasOwnProperty.call(message, "createdAt"))
                writer.uint32(/* id 5, wireType 0 =*/40).int64(message.createdAt);
            if (message.startedAt != null && Object.hasOwnProperty.call(message, "startedAt"))
                writer.uint32(/* id 6, wireType 0 =*/48).int64(message.startedAt);
            if (message.finishedAt != null && Object.hasOwnProperty.call(message, "finishedAt"))
                writer.uint32(/* id 7, wireType 0 =*/56).int64(message.finishedAt);
            if (message.errorMsg != null && Object.hasOwnProperty.call(message, "errorMsg"))
                writer.uint32(/* id 8, wireType 2 =*/66).string(message.errorMsg);
            return writer;
        };

        /**
         * Encodes the specified TaskInfo message, length delimited. Does not implicitly {@link zho.TaskInfo.verify|verify} messages.
         * @function encodeDelimited
         * @memberof zho.TaskInfo
         * @static
         * @param {zho.ITaskInfo} message TaskInfo message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        TaskInfo.encodeDelimited = function encodeDelimited(message, writer) {
            return this.encode(message, writer).ldelim();
        };

        /**
         * Decodes a TaskInfo message from the specified reader or buffer.
         * @function decode
         * @memberof zho.TaskInfo
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @param {number} [length] Message length if known beforehand
         * @returns {zho.TaskInfo} TaskInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        TaskInfo.decode = function decode(reader, length, error) {
            if (!(reader instanceof $Reader))
                reader = $Reader.create(reader);
            let end = length === undefined ? reader.len : reader.pos + length, message = new $root.zho.TaskInfo();
            while (reader.pos < end) {
                let tag = reader.uint32();
                if (tag === error)
                    break;
                switch (tag >>> 3) {
                case 1: {
                        message.taskId = reader.string();
                        break;
                    }
                case 2: {
                        message.taskName = reader.string();
                        break;
                    }
                case 3: {
                        message.nodeId = reader.string();
                        break;
                    }
                case 4: {
                        message.state = reader.int32();
                        break;
                    }
                case 5: {
                        message.createdAt = reader.int64();
                        break;
                    }
                case 6: {
                        message.startedAt = reader.int64();
                        break;
                    }
                case 7: {
                        message.finishedAt = reader.int64();
                        break;
                    }
                case 8: {
                        message.errorMsg = reader.string();
                        break;
                    }
                default:
                    reader.skipType(tag & 7);
                    break;
                }
            }
            return message;
        };

        /**
         * Decodes a TaskInfo message from the specified reader or buffer, length delimited.
         * @function decodeDelimited
         * @memberof zho.TaskInfo
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @returns {zho.TaskInfo} TaskInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        TaskInfo.decodeDelimited = function decodeDelimited(reader) {
            if (!(reader instanceof $Reader))
                reader = new $Reader(reader);
            return this.decode(reader, reader.uint32());
        };

        /**
         * Verifies a TaskInfo message.
         * @function verify
         * @memberof zho.TaskInfo
         * @static
         * @param {Object.<string,*>} message Plain object to verify
         * @returns {string|null} `null` if valid, otherwise the reason why it is not
         */
        TaskInfo.verify = function verify(message) {
            if (typeof message !== "object" || message === null)
                return "object expected";
            if (message.taskId != null && message.hasOwnProperty("taskId"))
                if (!$util.isString(message.taskId))
                    return "taskId: string expected";
            if (message.taskName != null && message.hasOwnProperty("taskName"))
                if (!$util.isString(message.taskName))
                    return "taskName: string expected";
            if (message.nodeId != null && message.hasOwnProperty("nodeId"))
                if (!$util.isString(message.nodeId))
                    return "nodeId: string expected";
            if (message.state != null && message.hasOwnProperty("state"))
                switch (message.state) {
                default:
                    return "state: enum value expected";
                case 0:
                case 1:
                case 2:
                case 3:
                case 4:
                    break;
                }
            if (message.createdAt != null && message.hasOwnProperty("createdAt"))
                if (!$util.isInteger(message.createdAt) && !(message.createdAt && $util.isInteger(message.createdAt.low) && $util.isInteger(message.createdAt.high)))
                    return "createdAt: integer|Long expected";
            if (message.startedAt != null && message.hasOwnProperty("startedAt"))
                if (!$util.isInteger(message.startedAt) && !(message.startedAt && $util.isInteger(message.startedAt.low) && $util.isInteger(message.startedAt.high)))
                    return "startedAt: integer|Long expected";
            if (message.finishedAt != null && message.hasOwnProperty("finishedAt"))
                if (!$util.isInteger(message.finishedAt) && !(message.finishedAt && $util.isInteger(message.finishedAt.low) && $util.isInteger(message.finishedAt.high)))
                    return "finishedAt: integer|Long expected";
            if (message.errorMsg != null && message.hasOwnProperty("errorMsg"))
                if (!$util.isString(message.errorMsg))
                    return "errorMsg: string expected";
            return null;
        };

        /**
         * Creates a TaskInfo message from a plain object. Also converts values to their respective internal types.
         * @function fromObject
         * @memberof zho.TaskInfo
         * @static
         * @param {Object.<string,*>} object Plain object
         * @returns {zho.TaskInfo} TaskInfo
         */
        TaskInfo.fromObject = function fromObject(object) {
            if (object instanceof $root.zho.TaskInfo)
                return object;
            let message = new $root.zho.TaskInfo();
            if (object.taskId != null)
                message.taskId = String(object.taskId);
            if (object.taskName != null)
                message.taskName = String(object.taskName);
            if (object.nodeId != null)
                message.nodeId = String(object.nodeId);
            switch (object.state) {
            default:
                if (typeof object.state === "number") {
                    message.state = object.state;
                    break;
                }
                break;
            case "TASK_PENDING":
            case 0:
                message.state = 0;
                break;
            case "TASK_RUNNING":
            case 1:
                message.state = 1;
                break;
            case "TASK_SUCCESS":
            case 2:
                message.state = 2;
                break;
            case "TASK_FAILED":
            case 3:
                message.state = 3;
                break;
            case "TASK_CANCELLED":
            case 4:
                message.state = 4;
                break;
            }
            if (object.createdAt != null)
                if ($util.Long)
                    (message.createdAt = $util.Long.fromValue(object.createdAt)).unsigned = false;
                else if (typeof object.createdAt === "string")
                    message.createdAt = parseInt(object.createdAt, 10);
                else if (typeof object.createdAt === "number")
                    message.createdAt = object.createdAt;
                else if (typeof object.createdAt === "object")
                    message.createdAt = new $util.LongBits(object.createdAt.low >>> 0, object.createdAt.high >>> 0).toNumber();
            if (object.startedAt != null)
                if ($util.Long)
                    (message.startedAt = $util.Long.fromValue(object.startedAt)).unsigned = false;
                else if (typeof object.startedAt === "string")
                    message.startedAt = parseInt(object.startedAt, 10);
                else if (typeof object.startedAt === "number")
                    message.startedAt = object.startedAt;
                else if (typeof object.startedAt === "object")
                    message.startedAt = new $util.LongBits(object.startedAt.low >>> 0, object.startedAt.high >>> 0).toNumber();
            if (object.finishedAt != null)
                if ($util.Long)
                    (message.finishedAt = $util.Long.fromValue(object.finishedAt)).unsigned = false;
                else if (typeof object.finishedAt === "string")
                    message.finishedAt = parseInt(object.finishedAt, 10);
                else if (typeof object.finishedAt === "number")
                    message.finishedAt = object.finishedAt;
                else if (typeof object.finishedAt === "object")
                    message.finishedAt = new $util.LongBits(object.finishedAt.low >>> 0, object.finishedAt.high >>> 0).toNumber();
            if (object.errorMsg != null)
                message.errorMsg = String(object.errorMsg);
            return message;
        };

        /**
         * Creates a plain object from a TaskInfo message. Also converts values to other types if specified.
         * @function toObject
         * @memberof zho.TaskInfo
         * @static
         * @param {zho.TaskInfo} message TaskInfo
         * @param {$protobuf.IConversionOptions} [options] Conversion options
         * @returns {Object.<string,*>} Plain object
         */
        TaskInfo.toObject = function toObject(message, options) {
            if (!options)
                options = {};
            let object = {};
            if (options.defaults) {
                object.taskId = "";
                object.taskName = "";
                object.nodeId = "";
                object.state = options.enums === String ? "TASK_PENDING" : 0;
                if ($util.Long) {
                    let long = new $util.Long(0, 0, false);
                    object.createdAt = options.longs === String ? long.toString() : options.longs === Number ? long.toNumber() : long;
                } else
                    object.createdAt = options.longs === String ? "0" : 0;
                if ($util.Long) {
                    let long = new $util.Long(0, 0, false);
                    object.startedAt = options.longs === String ? long.toString() : options.longs === Number ? long.toNumber() : long;
                } else
                    object.startedAt = options.longs === String ? "0" : 0;
                if ($util.Long) {
                    let long = new $util.Long(0, 0, false);
                    object.finishedAt = options.longs === String ? long.toString() : options.longs === Number ? long.toNumber() : long;
                } else
                    object.finishedAt = options.longs === String ? "0" : 0;
                object.errorMsg = "";
            }
            if (message.taskId != null && message.hasOwnProperty("taskId"))
                object.taskId = message.taskId;
            if (message.taskName != null && message.hasOwnProperty("taskName"))
                object.taskName = message.taskName;
            if (message.nodeId != null && message.hasOwnProperty("nodeId"))
                object.nodeId = message.nodeId;
            if (message.state != null && message.hasOwnProperty("state"))
                object.state = options.enums === String ? $root.zho.TaskState[message.state] === undefined ? message.state : $root.zho.TaskState[message.state] : message.state;
            if (message.createdAt != null && message.hasOwnProperty("createdAt"))
                if (typeof message.createdAt === "number")
                    object.createdAt = options.longs === String ? String(message.createdAt) : message.createdAt;
                else
                    object.createdAt = options.longs === String ? $util.Long.prototype.toString.call(message.createdAt) : options.longs === Number ? new $util.LongBits(message.createdAt.low >>> 0, message.createdAt.high >>> 0).toNumber() : message.createdAt;
            if (message.startedAt != null && message.hasOwnProperty("startedAt"))
                if (typeof message.startedAt === "number")
                    object.startedAt = options.longs === String ? String(message.startedAt) : message.startedAt;
                else
                    object.startedAt = options.longs === String ? $util.Long.prototype.toString.call(message.startedAt) : options.longs === Number ? new $util.LongBits(message.startedAt.low >>> 0, message.startedAt.high >>> 0).toNumber() : message.startedAt;
            if (message.finishedAt != null && message.hasOwnProperty("finishedAt"))
                if (typeof message.finishedAt === "number")
                    object.finishedAt = options.longs === String ? String(message.finishedAt) : message.finishedAt;
                else
                    object.finishedAt = options.longs === String ? $util.Long.prototype.toString.call(message.finishedAt) : options.longs === Number ? new $util.LongBits(message.finishedAt.low >>> 0, message.finishedAt.high >>> 0).toNumber() : message.finishedAt;
            if (message.errorMsg != null && message.hasOwnProperty("errorMsg"))
                object.errorMsg = message.errorMsg;
            return object;
        };

        /**
         * Converts this TaskInfo to JSON.
         * @function toJSON
         * @memberof zho.TaskInfo
         * @instance
         * @returns {Object.<string,*>} JSON object
         */
        TaskInfo.prototype.toJSON = function toJSON() {
            return this.constructor.toObject(this, $protobuf.util.toJSONOptions);
        };

        /**
         * Gets the default type url for TaskInfo
         * @function getTypeUrl
         * @memberof zho.TaskInfo
         * @static
         * @param {string} [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns {string} The default type url
         */
        TaskInfo.getTypeUrl = function getTypeUrl(typeUrlPrefix) {
            if (typeUrlPrefix === undefined) {
                typeUrlPrefix = "type.googleapis.com";
            }
            return typeUrlPrefix + "/zho.TaskInfo";
        };

        return TaskInfo;
    })();

    zho.TaskExecuteRequest = (function() {

        /**
         * Properties of a TaskExecuteRequest.
         * @memberof zho
         * @interface ITaskExecuteRequest
         * @property {string|null} [taskId] TaskExecuteRequest taskId
         * @property {string|null} [taskName] TaskExecuteRequest taskName
         * @property {string|null} [targetNodeId] TaskExecuteRequest targetNodeId
         * @property {Object.<string,string>|null} [parameters] TaskExecuteRequest parameters
         */

        /**
         * Constructs a new TaskExecuteRequest.
         * @memberof zho
         * @classdesc Represents a TaskExecuteRequest.
         * @implements ITaskExecuteRequest
         * @constructor
         * @param {zho.ITaskExecuteRequest=} [properties] Properties to set
         */
        function TaskExecuteRequest(properties) {
            this.parameters = {};
            if (properties)
                for (let keys = Object.keys(properties), i = 0; i < keys.length; ++i)
                    if (properties[keys[i]] != null)
                        this[keys[i]] = properties[keys[i]];
        }

        /**
         * TaskExecuteRequest taskId.
         * @member {string} taskId
         * @memberof zho.TaskExecuteRequest
         * @instance
         */
        TaskExecuteRequest.prototype.taskId = "";

        /**
         * TaskExecuteRequest taskName.
         * @member {string} taskName
         * @memberof zho.TaskExecuteRequest
         * @instance
         */
        TaskExecuteRequest.prototype.taskName = "";

        /**
         * TaskExecuteRequest targetNodeId.
         * @member {string} targetNodeId
         * @memberof zho.TaskExecuteRequest
         * @instance
         */
        TaskExecuteRequest.prototype.targetNodeId = "";

        /**
         * TaskExecuteRequest parameters.
         * @member {Object.<string,string>} parameters
         * @memberof zho.TaskExecuteRequest
         * @instance
         */
        TaskExecuteRequest.prototype.parameters = $util.emptyObject;

        /**
         * Creates a new TaskExecuteRequest instance using the specified properties.
         * @function create
         * @memberof zho.TaskExecuteRequest
         * @static
         * @param {zho.ITaskExecuteRequest=} [properties] Properties to set
         * @returns {zho.TaskExecuteRequest} TaskExecuteRequest instance
         */
        TaskExecuteRequest.create = function create(properties) {
            return new TaskExecuteRequest(properties);
        };

        /**
         * Encodes the specified TaskExecuteRequest message. Does not implicitly {@link zho.TaskExecuteRequest.verify|verify} messages.
         * @function encode
         * @memberof zho.TaskExecuteRequest
         * @static
         * @param {zho.ITaskExecuteRequest} message TaskExecuteRequest message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        TaskExecuteRequest.encode = function encode(message, writer) {
            if (!writer)
                writer = $Writer.create();
            if (message.taskId != null && Object.hasOwnProperty.call(message, "taskId"))
                writer.uint32(/* id 1, wireType 2 =*/10).string(message.taskId);
            if (message.taskName != null && Object.hasOwnProperty.call(message, "taskName"))
                writer.uint32(/* id 2, wireType 2 =*/18).string(message.taskName);
            if (message.targetNodeId != null && Object.hasOwnProperty.call(message, "targetNodeId"))
                writer.uint32(/* id 3, wireType 2 =*/26).string(message.targetNodeId);
            if (message.parameters != null && Object.hasOwnProperty.call(message, "parameters"))
                for (let keys = Object.keys(message.parameters), i = 0; i < keys.length; ++i)
                    writer.uint32(/* id 4, wireType 2 =*/34).fork().uint32(/* id 1, wireType 2 =*/10).string(keys[i]).uint32(/* id 2, wireType 2 =*/18).string(message.parameters[keys[i]]).ldelim();
            return writer;
        };

        /**
         * Encodes the specified TaskExecuteRequest message, length delimited. Does not implicitly {@link zho.TaskExecuteRequest.verify|verify} messages.
         * @function encodeDelimited
         * @memberof zho.TaskExecuteRequest
         * @static
         * @param {zho.ITaskExecuteRequest} message TaskExecuteRequest message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        TaskExecuteRequest.encodeDelimited = function encodeDelimited(message, writer) {
            return this.encode(message, writer).ldelim();
        };

        /**
         * Decodes a TaskExecuteRequest message from the specified reader or buffer.
         * @function decode
         * @memberof zho.TaskExecuteRequest
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @param {number} [length] Message length if known beforehand
         * @returns {zho.TaskExecuteRequest} TaskExecuteRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        TaskExecuteRequest.decode = function decode(reader, length, error) {
            if (!(reader instanceof $Reader))
                reader = $Reader.create(reader);
            let end = length === undefined ? reader.len : reader.pos + length, message = new $root.zho.TaskExecuteRequest(), key, value;
            while (reader.pos < end) {
                let tag = reader.uint32();
                if (tag === error)
                    break;
                switch (tag >>> 3) {
                case 1: {
                        message.taskId = reader.string();
                        break;
                    }
                case 2: {
                        message.taskName = reader.string();
                        break;
                    }
                case 3: {
                        message.targetNodeId = reader.string();
                        break;
                    }
                case 4: {
                        if (message.parameters === $util.emptyObject)
                            message.parameters = {};
                        let end2 = reader.uint32() + reader.pos;
                        key = "";
                        value = "";
                        while (reader.pos < end2) {
                            let tag2 = reader.uint32();
                            switch (tag2 >>> 3) {
                            case 1:
                                key = reader.string();
                                break;
                            case 2:
                                value = reader.string();
                                break;
                            default:
                                reader.skipType(tag2 & 7);
                                break;
                            }
                        }
                        message.parameters[key] = value;
                        break;
                    }
                default:
                    reader.skipType(tag & 7);
                    break;
                }
            }
            return message;
        };

        /**
         * Decodes a TaskExecuteRequest message from the specified reader or buffer, length delimited.
         * @function decodeDelimited
         * @memberof zho.TaskExecuteRequest
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @returns {zho.TaskExecuteRequest} TaskExecuteRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        TaskExecuteRequest.decodeDelimited = function decodeDelimited(reader) {
            if (!(reader instanceof $Reader))
                reader = new $Reader(reader);
            return this.decode(reader, reader.uint32());
        };

        /**
         * Verifies a TaskExecuteRequest message.
         * @function verify
         * @memberof zho.TaskExecuteRequest
         * @static
         * @param {Object.<string,*>} message Plain object to verify
         * @returns {string|null} `null` if valid, otherwise the reason why it is not
         */
        TaskExecuteRequest.verify = function verify(message) {
            if (typeof message !== "object" || message === null)
                return "object expected";
            if (message.taskId != null && message.hasOwnProperty("taskId"))
                if (!$util.isString(message.taskId))
                    return "taskId: string expected";
            if (message.taskName != null && message.hasOwnProperty("taskName"))
                if (!$util.isString(message.taskName))
                    return "taskName: string expected";
            if (message.targetNodeId != null && message.hasOwnProperty("targetNodeId"))
                if (!$util.isString(message.targetNodeId))
                    return "targetNodeId: string expected";
            if (message.parameters != null && message.hasOwnProperty("parameters")) {
                if (!$util.isObject(message.parameters))
                    return "parameters: object expected";
                let key = Object.keys(message.parameters);
                for (let i = 0; i < key.length; ++i)
                    if (!$util.isString(message.parameters[key[i]]))
                        return "parameters: string{k:string} expected";
            }
            return null;
        };

        /**
         * Creates a TaskExecuteRequest message from a plain object. Also converts values to their respective internal types.
         * @function fromObject
         * @memberof zho.TaskExecuteRequest
         * @static
         * @param {Object.<string,*>} object Plain object
         * @returns {zho.TaskExecuteRequest} TaskExecuteRequest
         */
        TaskExecuteRequest.fromObject = function fromObject(object) {
            if (object instanceof $root.zho.TaskExecuteRequest)
                return object;
            let message = new $root.zho.TaskExecuteRequest();
            if (object.taskId != null)
                message.taskId = String(object.taskId);
            if (object.taskName != null)
                message.taskName = String(object.taskName);
            if (object.targetNodeId != null)
                message.targetNodeId = String(object.targetNodeId);
            if (object.parameters) {
                if (typeof object.parameters !== "object")
                    throw TypeError(".zho.TaskExecuteRequest.parameters: object expected");
                message.parameters = {};
                for (let keys = Object.keys(object.parameters), i = 0; i < keys.length; ++i)
                    message.parameters[keys[i]] = String(object.parameters[keys[i]]);
            }
            return message;
        };

        /**
         * Creates a plain object from a TaskExecuteRequest message. Also converts values to other types if specified.
         * @function toObject
         * @memberof zho.TaskExecuteRequest
         * @static
         * @param {zho.TaskExecuteRequest} message TaskExecuteRequest
         * @param {$protobuf.IConversionOptions} [options] Conversion options
         * @returns {Object.<string,*>} Plain object
         */
        TaskExecuteRequest.toObject = function toObject(message, options) {
            if (!options)
                options = {};
            let object = {};
            if (options.objects || options.defaults)
                object.parameters = {};
            if (options.defaults) {
                object.taskId = "";
                object.taskName = "";
                object.targetNodeId = "";
            }
            if (message.taskId != null && message.hasOwnProperty("taskId"))
                object.taskId = message.taskId;
            if (message.taskName != null && message.hasOwnProperty("taskName"))
                object.taskName = message.taskName;
            if (message.targetNodeId != null && message.hasOwnProperty("targetNodeId"))
                object.targetNodeId = message.targetNodeId;
            let keys2;
            if (message.parameters && (keys2 = Object.keys(message.parameters)).length) {
                object.parameters = {};
                for (let j = 0; j < keys2.length; ++j)
                    object.parameters[keys2[j]] = message.parameters[keys2[j]];
            }
            return object;
        };

        /**
         * Converts this TaskExecuteRequest to JSON.
         * @function toJSON
         * @memberof zho.TaskExecuteRequest
         * @instance
         * @returns {Object.<string,*>} JSON object
         */
        TaskExecuteRequest.prototype.toJSON = function toJSON() {
            return this.constructor.toObject(this, $protobuf.util.toJSONOptions);
        };

        /**
         * Gets the default type url for TaskExecuteRequest
         * @function getTypeUrl
         * @memberof zho.TaskExecuteRequest
         * @static
         * @param {string} [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns {string} The default type url
         */
        TaskExecuteRequest.getTypeUrl = function getTypeUrl(typeUrlPrefix) {
            if (typeUrlPrefix === undefined) {
                typeUrlPrefix = "type.googleapis.com";
            }
            return typeUrlPrefix + "/zho.TaskExecuteRequest";
        };

        return TaskExecuteRequest;
    })();

    zho.TaskExecuteResponse = (function() {

        /**
         * Properties of a TaskExecuteResponse.
         * @memberof zho
         * @interface ITaskExecuteResponse
         * @property {boolean|null} [success] TaskExecuteResponse success
         * @property {string|null} [taskId] TaskExecuteResponse taskId
         * @property {string|null} [message] TaskExecuteResponse message
         */

        /**
         * Constructs a new TaskExecuteResponse.
         * @memberof zho
         * @classdesc Represents a TaskExecuteResponse.
         * @implements ITaskExecuteResponse
         * @constructor
         * @param {zho.ITaskExecuteResponse=} [properties] Properties to set
         */
        function TaskExecuteResponse(properties) {
            if (properties)
                for (let keys = Object.keys(properties), i = 0; i < keys.length; ++i)
                    if (properties[keys[i]] != null)
                        this[keys[i]] = properties[keys[i]];
        }

        /**
         * TaskExecuteResponse success.
         * @member {boolean} success
         * @memberof zho.TaskExecuteResponse
         * @instance
         */
        TaskExecuteResponse.prototype.success = false;

        /**
         * TaskExecuteResponse taskId.
         * @member {string} taskId
         * @memberof zho.TaskExecuteResponse
         * @instance
         */
        TaskExecuteResponse.prototype.taskId = "";

        /**
         * TaskExecuteResponse message.
         * @member {string} message
         * @memberof zho.TaskExecuteResponse
         * @instance
         */
        TaskExecuteResponse.prototype.message = "";

        /**
         * Creates a new TaskExecuteResponse instance using the specified properties.
         * @function create
         * @memberof zho.TaskExecuteResponse
         * @static
         * @param {zho.ITaskExecuteResponse=} [properties] Properties to set
         * @returns {zho.TaskExecuteResponse} TaskExecuteResponse instance
         */
        TaskExecuteResponse.create = function create(properties) {
            return new TaskExecuteResponse(properties);
        };

        /**
         * Encodes the specified TaskExecuteResponse message. Does not implicitly {@link zho.TaskExecuteResponse.verify|verify} messages.
         * @function encode
         * @memberof zho.TaskExecuteResponse
         * @static
         * @param {zho.ITaskExecuteResponse} message TaskExecuteResponse message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        TaskExecuteResponse.encode = function encode(message, writer) {
            if (!writer)
                writer = $Writer.create();
            if (message.success != null && Object.hasOwnProperty.call(message, "success"))
                writer.uint32(/* id 1, wireType 0 =*/8).bool(message.success);
            if (message.taskId != null && Object.hasOwnProperty.call(message, "taskId"))
                writer.uint32(/* id 2, wireType 2 =*/18).string(message.taskId);
            if (message.message != null && Object.hasOwnProperty.call(message, "message"))
                writer.uint32(/* id 3, wireType 2 =*/26).string(message.message);
            return writer;
        };

        /**
         * Encodes the specified TaskExecuteResponse message, length delimited. Does not implicitly {@link zho.TaskExecuteResponse.verify|verify} messages.
         * @function encodeDelimited
         * @memberof zho.TaskExecuteResponse
         * @static
         * @param {zho.ITaskExecuteResponse} message TaskExecuteResponse message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        TaskExecuteResponse.encodeDelimited = function encodeDelimited(message, writer) {
            return this.encode(message, writer).ldelim();
        };

        /**
         * Decodes a TaskExecuteResponse message from the specified reader or buffer.
         * @function decode
         * @memberof zho.TaskExecuteResponse
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @param {number} [length] Message length if known beforehand
         * @returns {zho.TaskExecuteResponse} TaskExecuteResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        TaskExecuteResponse.decode = function decode(reader, length, error) {
            if (!(reader instanceof $Reader))
                reader = $Reader.create(reader);
            let end = length === undefined ? reader.len : reader.pos + length, message = new $root.zho.TaskExecuteResponse();
            while (reader.pos < end) {
                let tag = reader.uint32();
                if (tag === error)
                    break;
                switch (tag >>> 3) {
                case 1: {
                        message.success = reader.bool();
                        break;
                    }
                case 2: {
                        message.taskId = reader.string();
                        break;
                    }
                case 3: {
                        message.message = reader.string();
                        break;
                    }
                default:
                    reader.skipType(tag & 7);
                    break;
                }
            }
            return message;
        };

        /**
         * Decodes a TaskExecuteResponse message from the specified reader or buffer, length delimited.
         * @function decodeDelimited
         * @memberof zho.TaskExecuteResponse
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @returns {zho.TaskExecuteResponse} TaskExecuteResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        TaskExecuteResponse.decodeDelimited = function decodeDelimited(reader) {
            if (!(reader instanceof $Reader))
                reader = new $Reader(reader);
            return this.decode(reader, reader.uint32());
        };

        /**
         * Verifies a TaskExecuteResponse message.
         * @function verify
         * @memberof zho.TaskExecuteResponse
         * @static
         * @param {Object.<string,*>} message Plain object to verify
         * @returns {string|null} `null` if valid, otherwise the reason why it is not
         */
        TaskExecuteResponse.verify = function verify(message) {
            if (typeof message !== "object" || message === null)
                return "object expected";
            if (message.success != null && message.hasOwnProperty("success"))
                if (typeof message.success !== "boolean")
                    return "success: boolean expected";
            if (message.taskId != null && message.hasOwnProperty("taskId"))
                if (!$util.isString(message.taskId))
                    return "taskId: string expected";
            if (message.message != null && message.hasOwnProperty("message"))
                if (!$util.isString(message.message))
                    return "message: string expected";
            return null;
        };

        /**
         * Creates a TaskExecuteResponse message from a plain object. Also converts values to their respective internal types.
         * @function fromObject
         * @memberof zho.TaskExecuteResponse
         * @static
         * @param {Object.<string,*>} object Plain object
         * @returns {zho.TaskExecuteResponse} TaskExecuteResponse
         */
        TaskExecuteResponse.fromObject = function fromObject(object) {
            if (object instanceof $root.zho.TaskExecuteResponse)
                return object;
            let message = new $root.zho.TaskExecuteResponse();
            if (object.success != null)
                message.success = Boolean(object.success);
            if (object.taskId != null)
                message.taskId = String(object.taskId);
            if (object.message != null)
                message.message = String(object.message);
            return message;
        };

        /**
         * Creates a plain object from a TaskExecuteResponse message. Also converts values to other types if specified.
         * @function toObject
         * @memberof zho.TaskExecuteResponse
         * @static
         * @param {zho.TaskExecuteResponse} message TaskExecuteResponse
         * @param {$protobuf.IConversionOptions} [options] Conversion options
         * @returns {Object.<string,*>} Plain object
         */
        TaskExecuteResponse.toObject = function toObject(message, options) {
            if (!options)
                options = {};
            let object = {};
            if (options.defaults) {
                object.success = false;
                object.taskId = "";
                object.message = "";
            }
            if (message.success != null && message.hasOwnProperty("success"))
                object.success = message.success;
            if (message.taskId != null && message.hasOwnProperty("taskId"))
                object.taskId = message.taskId;
            if (message.message != null && message.hasOwnProperty("message"))
                object.message = message.message;
            return object;
        };

        /**
         * Converts this TaskExecuteResponse to JSON.
         * @function toJSON
         * @memberof zho.TaskExecuteResponse
         * @instance
         * @returns {Object.<string,*>} JSON object
         */
        TaskExecuteResponse.prototype.toJSON = function toJSON() {
            return this.constructor.toObject(this, $protobuf.util.toJSONOptions);
        };

        /**
         * Gets the default type url for TaskExecuteResponse
         * @function getTypeUrl
         * @memberof zho.TaskExecuteResponse
         * @static
         * @param {string} [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns {string} The default type url
         */
        TaskExecuteResponse.getTypeUrl = function getTypeUrl(typeUrlPrefix) {
            if (typeUrlPrefix === undefined) {
                typeUrlPrefix = "type.googleapis.com";
            }
            return typeUrlPrefix + "/zho.TaskExecuteResponse";
        };

        return TaskExecuteResponse;
    })();

    zho.LogMessage = (function() {

        /**
         * Properties of a LogMessage.
         * @memberof zho
         * @interface ILogMessage
         * @property {string|null} [nodeId] LogMessage nodeId
         * @property {number|null} [level] LogMessage level
         * @property {string|null} [message] LogMessage message
         * @property {number|Long|null} [timestamp] LogMessage timestamp
         * @property {string|null} [source] LogMessage source
         */

        /**
         * Constructs a new LogMessage.
         * @memberof zho
         * @classdesc Represents a LogMessage.
         * @implements ILogMessage
         * @constructor
         * @param {zho.ILogMessage=} [properties] Properties to set
         */
        function LogMessage(properties) {
            if (properties)
                for (let keys = Object.keys(properties), i = 0; i < keys.length; ++i)
                    if (properties[keys[i]] != null)
                        this[keys[i]] = properties[keys[i]];
        }

        /**
         * LogMessage nodeId.
         * @member {string} nodeId
         * @memberof zho.LogMessage
         * @instance
         */
        LogMessage.prototype.nodeId = "";

        /**
         * LogMessage level.
         * @member {number} level
         * @memberof zho.LogMessage
         * @instance
         */
        LogMessage.prototype.level = 0;

        /**
         * LogMessage message.
         * @member {string} message
         * @memberof zho.LogMessage
         * @instance
         */
        LogMessage.prototype.message = "";

        /**
         * LogMessage timestamp.
         * @member {number|Long} timestamp
         * @memberof zho.LogMessage
         * @instance
         */
        LogMessage.prototype.timestamp = $util.Long ? $util.Long.fromBits(0,0,false) : 0;

        /**
         * LogMessage source.
         * @member {string} source
         * @memberof zho.LogMessage
         * @instance
         */
        LogMessage.prototype.source = "";

        /**
         * Creates a new LogMessage instance using the specified properties.
         * @function create
         * @memberof zho.LogMessage
         * @static
         * @param {zho.ILogMessage=} [properties] Properties to set
         * @returns {zho.LogMessage} LogMessage instance
         */
        LogMessage.create = function create(properties) {
            return new LogMessage(properties);
        };

        /**
         * Encodes the specified LogMessage message. Does not implicitly {@link zho.LogMessage.verify|verify} messages.
         * @function encode
         * @memberof zho.LogMessage
         * @static
         * @param {zho.ILogMessage} message LogMessage message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        LogMessage.encode = function encode(message, writer) {
            if (!writer)
                writer = $Writer.create();
            if (message.nodeId != null && Object.hasOwnProperty.call(message, "nodeId"))
                writer.uint32(/* id 1, wireType 2 =*/10).string(message.nodeId);
            if (message.level != null && Object.hasOwnProperty.call(message, "level"))
                writer.uint32(/* id 2, wireType 0 =*/16).int32(message.level);
            if (message.message != null && Object.hasOwnProperty.call(message, "message"))
                writer.uint32(/* id 3, wireType 2 =*/26).string(message.message);
            if (message.timestamp != null && Object.hasOwnProperty.call(message, "timestamp"))
                writer.uint32(/* id 4, wireType 0 =*/32).int64(message.timestamp);
            if (message.source != null && Object.hasOwnProperty.call(message, "source"))
                writer.uint32(/* id 5, wireType 2 =*/42).string(message.source);
            return writer;
        };

        /**
         * Encodes the specified LogMessage message, length delimited. Does not implicitly {@link zho.LogMessage.verify|verify} messages.
         * @function encodeDelimited
         * @memberof zho.LogMessage
         * @static
         * @param {zho.ILogMessage} message LogMessage message or plain object to encode
         * @param {$protobuf.Writer} [writer] Writer to encode to
         * @returns {$protobuf.Writer} Writer
         */
        LogMessage.encodeDelimited = function encodeDelimited(message, writer) {
            return this.encode(message, writer).ldelim();
        };

        /**
         * Decodes a LogMessage message from the specified reader or buffer.
         * @function decode
         * @memberof zho.LogMessage
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @param {number} [length] Message length if known beforehand
         * @returns {zho.LogMessage} LogMessage
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        LogMessage.decode = function decode(reader, length, error) {
            if (!(reader instanceof $Reader))
                reader = $Reader.create(reader);
            let end = length === undefined ? reader.len : reader.pos + length, message = new $root.zho.LogMessage();
            while (reader.pos < end) {
                let tag = reader.uint32();
                if (tag === error)
                    break;
                switch (tag >>> 3) {
                case 1: {
                        message.nodeId = reader.string();
                        break;
                    }
                case 2: {
                        message.level = reader.int32();
                        break;
                    }
                case 3: {
                        message.message = reader.string();
                        break;
                    }
                case 4: {
                        message.timestamp = reader.int64();
                        break;
                    }
                case 5: {
                        message.source = reader.string();
                        break;
                    }
                default:
                    reader.skipType(tag & 7);
                    break;
                }
            }
            return message;
        };

        /**
         * Decodes a LogMessage message from the specified reader or buffer, length delimited.
         * @function decodeDelimited
         * @memberof zho.LogMessage
         * @static
         * @param {$protobuf.Reader|Uint8Array} reader Reader or buffer to decode from
         * @returns {zho.LogMessage} LogMessage
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        LogMessage.decodeDelimited = function decodeDelimited(reader) {
            if (!(reader instanceof $Reader))
                reader = new $Reader(reader);
            return this.decode(reader, reader.uint32());
        };

        /**
         * Verifies a LogMessage message.
         * @function verify
         * @memberof zho.LogMessage
         * @static
         * @param {Object.<string,*>} message Plain object to verify
         * @returns {string|null} `null` if valid, otherwise the reason why it is not
         */
        LogMessage.verify = function verify(message) {
            if (typeof message !== "object" || message === null)
                return "object expected";
            if (message.nodeId != null && message.hasOwnProperty("nodeId"))
                if (!$util.isString(message.nodeId))
                    return "nodeId: string expected";
            if (message.level != null && message.hasOwnProperty("level"))
                if (!$util.isInteger(message.level))
                    return "level: integer expected";
            if (message.message != null && message.hasOwnProperty("message"))
                if (!$util.isString(message.message))
                    return "message: string expected";
            if (message.timestamp != null && message.hasOwnProperty("timestamp"))
                if (!$util.isInteger(message.timestamp) && !(message.timestamp && $util.isInteger(message.timestamp.low) && $util.isInteger(message.timestamp.high)))
                    return "timestamp: integer|Long expected";
            if (message.source != null && message.hasOwnProperty("source"))
                if (!$util.isString(message.source))
                    return "source: string expected";
            return null;
        };

        /**
         * Creates a LogMessage message from a plain object. Also converts values to their respective internal types.
         * @function fromObject
         * @memberof zho.LogMessage
         * @static
         * @param {Object.<string,*>} object Plain object
         * @returns {zho.LogMessage} LogMessage
         */
        LogMessage.fromObject = function fromObject(object) {
            if (object instanceof $root.zho.LogMessage)
                return object;
            let message = new $root.zho.LogMessage();
            if (object.nodeId != null)
                message.nodeId = String(object.nodeId);
            if (object.level != null)
                message.level = object.level | 0;
            if (object.message != null)
                message.message = String(object.message);
            if (object.timestamp != null)
                if ($util.Long)
                    (message.timestamp = $util.Long.fromValue(object.timestamp)).unsigned = false;
                else if (typeof object.timestamp === "string")
                    message.timestamp = parseInt(object.timestamp, 10);
                else if (typeof object.timestamp === "number")
                    message.timestamp = object.timestamp;
                else if (typeof object.timestamp === "object")
                    message.timestamp = new $util.LongBits(object.timestamp.low >>> 0, object.timestamp.high >>> 0).toNumber();
            if (object.source != null)
                message.source = String(object.source);
            return message;
        };

        /**
         * Creates a plain object from a LogMessage message. Also converts values to other types if specified.
         * @function toObject
         * @memberof zho.LogMessage
         * @static
         * @param {zho.LogMessage} message LogMessage
         * @param {$protobuf.IConversionOptions} [options] Conversion options
         * @returns {Object.<string,*>} Plain object
         */
        LogMessage.toObject = function toObject(message, options) {
            if (!options)
                options = {};
            let object = {};
            if (options.defaults) {
                object.nodeId = "";
                object.level = 0;
                object.message = "";
                if ($util.Long) {
                    let long = new $util.Long(0, 0, false);
                    object.timestamp = options.longs === String ? long.toString() : options.longs === Number ? long.toNumber() : long;
                } else
                    object.timestamp = options.longs === String ? "0" : 0;
                object.source = "";
            }
            if (message.nodeId != null && message.hasOwnProperty("nodeId"))
                object.nodeId = message.nodeId;
            if (message.level != null && message.hasOwnProperty("level"))
                object.level = message.level;
            if (message.message != null && message.hasOwnProperty("message"))
                object.message = message.message;
            if (message.timestamp != null && message.hasOwnProperty("timestamp"))
                if (typeof message.timestamp === "number")
                    object.timestamp = options.longs === String ? String(message.timestamp) : message.timestamp;
                else
                    object.timestamp = options.longs === String ? $util.Long.prototype.toString.call(message.timestamp) : options.longs === Number ? new $util.LongBits(message.timestamp.low >>> 0, message.timestamp.high >>> 0).toNumber() : message.timestamp;
            if (message.source != null && message.hasOwnProperty("source"))
                object.source = message.source;
            return object;
        };

        /**
         * Converts this LogMessage to JSON.
         * @function toJSON
         * @memberof zho.LogMessage
         * @instance
         * @returns {Object.<string,*>} JSON object
         */
        LogMessage.prototype.toJSON = function toJSON() {
            return this.constructor.toObject(this, $protobuf.util.toJSONOptions);
        };

        /**
         * Gets the default type url for LogMessage
         * @function getTypeUrl
         * @memberof zho.LogMessage
         * @static
         * @param {string} [typeUrlPrefix] your custom typeUrlPrefix(default "type.googleapis.com")
         * @returns {string} The default type url
         */
        LogMessage.getTypeUrl = function getTypeUrl(typeUrlPrefix) {
            if (typeUrlPrefix === undefined) {
                typeUrlPrefix = "type.googleapis.com";
            }
            return typeUrlPrefix + "/zho.LogMessage";
        };

        return LogMessage;
    })();

    return zho;
})();

export { $root as default };
