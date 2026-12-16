import test from 'node:test';
import assert from 'node:assert/strict';
import {connect} from 'node:net';
import {once} from 'node:events';
import {journeyFixture} from './step5-journey-fixture.mjs';

test('fixture shutdown releases a browser request interrupted during upload',async t=>{
 const f=await journeyFixture();
 const {hostname,port}=new URL(f.origin);
 const client=connect({host:hostname,port:Number(port)});
 t.after(()=>client.destroy());
 await once(client,'connect');
 // A 100 Continue proves the server accepted the request and is reading its body.
 client.write('POST /api/buyers/research HTTP/1.1\r\nHost: localhost\r\nContent-Length: 2\r\nExpect: 100-continue\r\n\r\n{');
 const [response]=await once(client,'data');
 assert.match(response.toString(),/100 Continue/);
 const closed=once(client,'close');
 await f.close();
 await closed;
 assert.ok(client.destroyed);
});
